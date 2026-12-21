"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Alert, Box, Button, CircularProgress, Divider, MenuItem, Stack, TextField, Typography, useTheme } from "@mui/material";
import Icon from "../Icon";
import { InfoNote, PageHeader, SectionCard, postJson } from "../ui";
import type { HardwareCatalogue, ServiceRequest } from "@/lib/types";
import { money } from "@/lib/format";

export interface FormOptions {
  hardware: HardwareCatalogue[];
  companies: { companyName: string; businessUnit: string }[];
  countries: string[];
  departments: string[];
  requestTypes: string[];
  hods: { name: string; email: string }[];
  minDate: string;
}

type F = {
  country: string; businessUnit: string; companyName: string; departmentName: string; costCentre: string; requestType: string;
  hardwareType: string; quantity: string; requestedFor: string; description: string; deliveryAddress: string; neededBy: string;
  hodEmail: string; justification: string;
};

/** Demo only: sample requests for "Fill demo data". Hardware types must exist in the catalogue. */
const DEMO_SAMPLES = [
  {
    hardwareType: "27-inch monitor", quantity: "3", daysAhead: 21,
    requestedFor: "wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example",
    description: "Height-adjustable stand and USB-C with power delivery, so the engineers can use one cable from their laptops.",
    deliveryAddress: "Head office, Level 5, IT Infrastructure team",
    justification: "The infrastructure team is moving to dual-screen workstations for the monitoring dashboards. Three engineers currently share one older 22-inch screen.",
  },
  {
    hardwareType: "14-inch laptop", quantity: "2", daysAhead: 28,
    requestedFor: "nurul.huda@company.example, hafiz.ismail@company.example",
    description: "At least 16 GB RAM and 512 GB SSD, Windows 11 Pro.",
    deliveryAddress: "Head office, Level 3, Finance and Planning",
    justification: "Two new analysts join the planning team next month and need laptops for the budgeting tools.",
  },
  {
    hardwareType: "USB-C docking station", quantity: "4", daysAhead: 14,
    requestedFor: "aisyah.rahman@company.example, wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example",
    description: "Dual display output and 100 W charging.",
    deliveryAddress: "Site Office B, Level 2, Project Controls",
    justification: "The project controls team moves to hot desks at Site Office B and needs docks to connect their laptops to the shared monitors.",
  },
  {
    hardwareType: "Wireless headset", quantity: "5", daysAhead: 10,
    requestedFor: "aisyah.rahman@company.example, wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example, hafiz.ismail@company.example",
    description: "Noise-cancelling microphone, certified for Microsoft Teams.",
    deliveryAddress: "Head office, Level 5, IT Service Desk",
    justification: "The service desk is taking more calls on Teams. The current wired headsets are failing and tie agents to their desks.",
  },
];

/** A YYYY-MM-DD date the given number of days after another. */
function addDays(ymd: string, days: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function RequestForm({ options, defaults, draft, notice, errorNotice }: {
  options: FormOptions; defaults: F; draft: ServiceRequest | null; notice?: string; errorNotice?: string;
}) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  const [f, setF] = useState<F>(() =>
    draft
      ? {
          country: draft.country, businessUnit: draft.businessUnit, companyName: draft.companyName, departmentName: draft.departmentName,
          costCentre: draft.costCentre, requestType: draft.requestType, hardwareType: draft.hardwareType,
          quantity: draft.quantity ? String(draft.quantity) : "", requestedFor: draft.requestedFor, description: draft.description,
          deliveryAddress: draft.deliveryAddress, neededBy: draft.neededBy, hodEmail: draft.hodEmail || defaults.hodEmail, justification: draft.justification,
        }
      : defaults,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"draft" | "submit" | null>(null);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(
    errorNotice ? { type: "error", text: errorNotice } : notice ? { type: "success", text: notice } : null,
  );

  const hw = options.hardware.find((h) => h.hardwareType === f.hardwareType);
  const qty = Math.max(0, Math.floor(Number(f.quantity) || 0));
  const est = hw ? qty * hw.placeholderUnitPrice : 0;
  const businessUnits = useMemo(() => [...new Set(options.companies.map((c) => c.businessUnit))], [options.companies]);

  const set = (k: keyof F) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    setF((p) => {
      const n = { ...p, [k]: v };
      if (k === "companyName") n.businessUnit = options.companies.find((c) => c.companyName === v)?.businessUnit ?? p.businessUnit;
      return n;
    });
    if (errors[k]) setErrors((p) => { const n = { ...p }; delete n[k]; return n; });
  };

  async function save(submit: boolean) {
    setBusy(submit ? "submit" : "draft");
    setMessage(null);
    const { ok, data } = await postJson("/api/requests", { ...f, quantity: f.quantity === "" ? undefined : Number(f.quantity), submit, draftId: draft?.requestId });
    setBusy(null);
    if (!ok) {
      // Opus failed after the request was saved as a new draft: continue on that draft, so a retry reuses it.
      if (submit && !draft && data.requestId) {
        router.replace(`/requester/new?draft=${data.requestId}&failed=1`);
        router.refresh();
        return;
      }
      setErrors(data.fields ?? {});
      setMessage({ type: "error", text: data.error ?? "Something went wrong" });
      return;
    }
    const id = String(data.requestId);
    if (submit) {
      router.push(`/requester/requests/${id}?submitted=1`);
      router.refresh();
    } else {
      setMessage({ type: "success", text: `Draft ${id} saved. You can continue it from My requests.` });
      if (!draft) router.replace(`/requester/new?draft=${id}&saved=1`);
      router.refresh();
    }
  }

  // Demo helper: fills the form with the next sample (organisation and HOD keep the requester's defaults).
  const [sampleIndex, setSampleIndex] = useState(0);
  function fillDemo() {
    const d = DEMO_SAMPLES[sampleIndex % DEMO_SAMPLES.length]!;
    const hardwareType = options.hardware.some((h) => h.hardwareType === d.hardwareType) ? d.hardwareType : options.hardware[0]?.hardwareType ?? "";
    setF((p) => ({
      ...p,
      costCentre: p.costCentre || defaults.costCentre || "IT-1100",
      hodEmail: p.hodEmail || defaults.hodEmail,
      hardwareType, quantity: d.quantity, requestedFor: d.requestedFor, description: d.description,
      deliveryAddress: d.deliveryAddress, neededBy: addDays(options.minDate, d.daysAhead), justification: d.justification,
    }));
    setSampleIndex((i) => i + 1);
    setErrors({});
    setMessage(null);
  }

  const err = (k: keyof F) => ({ error: !!errors[k], helperText: errors[k] });
  const grid2 = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 2 } as const;

  return (
    <>
      <PageHeader
        title={draft ? `Continue draft ${draft.requestId}` : "New request"}
        subtitle="One item per request. Raise separate requests for different hardware types."
        back={{ href: "/requester", label: "Dashboard" }}
        actions={
          <Button variant="outlined" onClick={fillDemo} disabled={!!busy} startIcon={<Icon name="auto_fix_high" size={18} />}>
            Fill demo data
          </Button>
        }
      />
      {message && <Alert severity={message.type} sx={{ mb: 2 }} role="status">{message.text}</Alert>}
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); save(true); }} sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 3, alignItems: "start" }}>
        <Stack gap={3}>
          <SectionCard title="Organisation" icon="apartment" id="org-h">
            <Box sx={grid2}>
              <TextField select label="Country" required value={f.country} onChange={set("country")} {...err("country")}>
                {options.countries.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
              <TextField select label="Business unit" required value={f.businessUnit} onChange={set("businessUnit")} {...err("businessUnit")}>
                {businessUnits.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
              <TextField select label="Company" required value={f.companyName} onChange={set("companyName")} {...err("companyName")}>
                {options.companies.map((c) => <MenuItem key={c.companyName} value={c.companyName}>{c.companyName}</MenuItem>)}
              </TextField>
              <TextField select label="Department" required value={f.departmentName} onChange={set("departmentName")} {...err("departmentName")}>
                {options.departments.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
              <TextField label="Cost centre" required value={f.costCentre} onChange={set("costCentre")} placeholder="e.g. IT-1100" {...err("costCentre")} />
              <TextField select label="Request type" required value={f.requestType} onChange={set("requestType")} {...err("requestType")}>
                {options.requestTypes.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
            </Box>
          </SectionCard>

          <SectionCard title="Item" icon="devices" id="item-h">
            <Stack gap={2}>
              <Box sx={grid2}>
                <TextField select label="Hardware type" required value={f.hardwareType} onChange={set("hardwareType")}
                  error={!!errors.hardwareType} helperText={errors.hardwareType ?? "Placeholder price per unit. IT Procurement picks the exact model."}>
                  {options.hardware.map((h) => <MenuItem key={h.hardwareType} value={h.hardwareType}>{h.hardwareType} | {money(h.placeholderUnitPrice)}</MenuItem>)}
                </TextField>
                <TextField label="Quantity" required type="number" value={f.quantity} onChange={set("quantity")}
                  slotProps={{ htmlInput: { min: 1, step: 1, inputMode: "numeric" } }}
                  error={!!errors.quantity} helperText={errors.quantity ?? "One per team member"} />
              </Box>
              <TextField label="Requested for (emails)" required value={f.requestedFor} onChange={set("requestedFor")}
                placeholder="name@company.example, name@company.example"
                error={!!errors.requestedFor} helperText={errors.requestedFor ?? "Comma-separated emails of the people who will use the items"} />
              <TextField label="Description (optional)" multiline minRows={3} value={f.description} onChange={set("description")}
                placeholder="Add any extra detail, such as a preferred brand, specification or accessories"
                slotProps={{ htmlInput: { maxLength: 1000 } }}
                error={!!errors.description} helperText={errors.description ?? `Optional. Extra detail for IT Procurement and your HOD. ${f.description.length}/1,000`} />
            </Stack>
          </SectionCard>

          <SectionCard title="Delivery" icon="local_shipping" id="delivery-h">
            <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: 2 }}>
              <TextField label="Delivery address" required value={f.deliveryAddress} onChange={set("deliveryAddress")} placeholder="Head office, Level 5, IT Infrastructure team" {...err("deliveryAddress")} />
              <TextField label="Needed by" required type="date" value={f.neededBy} onChange={set("neededBy")}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: options.minDate } }}
                error={!!errors.neededBy} helperText={errors.neededBy ?? "Later than today"} />
            </Box>
          </SectionCard>

          <SectionCard title="Approval and justification" icon="how_to_reg" id="approval-h">
            <Stack gap={2}>
              <TextField select label="HOD (approver)" required value={f.hodEmail} onChange={set("hodEmail")} {...err("hodEmail")}>
                {options.hods.map((h) => <MenuItem key={h.email} value={h.email}>{h.name} · {h.email}</MenuItem>)}
              </TextField>
              <TextField label="Justification" required multiline minRows={3} value={f.justification} onChange={set("justification")}
                error={!!errors.justification} helperText={errors.justification ?? "Why the items are needed"} />
            </Stack>
          </SectionCard>

          <Stack direction="row" justifyContent="flex-end" gap={1.5}>
            <Button variant="text" onClick={() => save(false)} disabled={!!busy} startIcon={busy === "draft" ? <CircularProgress size={16} /> : <Icon name="save" size={18} />}>
              Save draft
            </Button>
            <Button type="submit" variant="contained" disabled={!!busy} startIcon={busy === "submit" ? <CircularProgress size={16} color="inherit" /> : <Icon name="send" size={18} />}>
              Submit request
            </Button>
          </Stack>
        </Stack>

        <Stack gap={2} sx={{ position: "sticky", top: 88 }}>
          <SectionCard tone="primary" dense>
            <Typography variant="caption" sx={{ opacity: 0.85 }}>Estimated cost</Typography>
            <Typography variant="h2" component="p" aria-live="polite">{money(est)}</Typography>
            <Typography variant="body2">
              {hw && qty ? `${qty} × ${money(hw.placeholderUnitPrice)} placeholder price` : "Choose a hardware type and quantity"}
            </Typography>
            <Divider sx={{ my: 1.5, borderColor: t.onPrimaryContainer, opacity: 0.2 }} />
            <Typography variant="caption">Indicative only. The final price comes from the vendor's quotation.</Typography>
          </SectionCard>
          <SectionCard title="What happens next" icon="route" dense>
            <Stack component="ol" gap={1.25} sx={{ m: 0, p: 0, listStyle: "none" }}>
              {[
                ["AI agent checks every field", "tertiary"],
                ["HOD reviews, with the AI agent's suggestion", "secondary"],
                ["IT Procurement requests quotes from registered vendors", "secondary"],
                ["PO approved", "secondary"],
              ].map(([s, tone], i) => (
                <Stack key={s} component="li" direction="row" gap={1.25} alignItems="flex-start">
                  <Box sx={{ width: 24, height: 24, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700,
                    bgcolor: tone === "tertiary" ? t.tertiaryContainer : t.secondaryContainer, color: tone === "tertiary" ? t.onTertiaryContainer : t.onSecondaryContainer }}>{i + 1}</Box>
                  <Typography variant="body2">{s}</Typography>
                </Stack>
              ))}
            </Stack>
          </SectionCard>
          <InfoNote>If your HOD returns the request, you can revise it once. A second rejection cancels it.</InfoNote>
        </Stack>
      </Box>
    </>
  );
}
