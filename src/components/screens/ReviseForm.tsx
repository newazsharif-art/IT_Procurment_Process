"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField, Typography, useTheme, type SxProps, type Theme } from "@mui/material";
import Icon from "../Icon";
import { InfoNote, PageHeader, SectionCard, ToneChip, postJson } from "../ui";
import type { HardwareCatalogue, ServiceRequest } from "@/lib/types";
import { fmtDate, fmtDateTime, money } from "@/lib/format";

type K = "hardwareType" | "quantity" | "requestedFor" | "description" | "deliveryAddress" | "neededBy" | "justification";
const LABELS: Record<K, string> = {
  hardwareType: "Hardware type", quantity: "Quantity", requestedFor: "Requested for", description: "Description",
  deliveryAddress: "Delivery address", neededBy: "Needed by", justification: "Justification",
};
const LONG: K[] = ["description", "justification", "requestedFor"];

/** `taskOpen`: Opus's requester-revision task is open; resubmitting completes it (spec 03). */
export default function ReviseForm({ sr, hardware, minDate, taskOpen }: { sr: ServiceRequest; hardware: HardwareCatalogue[]; minDate: string; taskOpen: boolean }) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  const orig: Record<K, string> = {
    hardwareType: sr.hardwareType, quantity: String(sr.quantity), requestedFor: sr.requestedFor, description: sr.description,
    deliveryAddress: sr.deliveryAddress, neededBy: sr.neededBy, justification: sr.justification,
  };
  const [f, setF] = useState(orig);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed = (Object.keys(orig) as K[]).filter((k) => f[k].trim() !== orig[k].trim());
  const hw = hardware.find((h) => h.hardwareType === f.hardwareType);
  const newEst = (hw?.placeholderUnitPrice ?? 0) * (Math.floor(Number(f.quantity)) || 0);
  const estChanged = Math.abs(newEst - sr.estimatedTotal) > 0.001;

  const display = (k: K, v: string) => (k === "neededBy" ? fmtDate(v) : v || "empty");
  const helper = (k: K, base?: string) => {
    if (errors[k]) return errors[k];
    if (!changed.includes(k)) return base;
    return LONG.includes(k) ? "Changed · answers the HOD's comment" : `Changed from ${display(k, orig[k])}`;
  };
  const changedSx = (k: K): SxProps<Theme> => (changed.includes(k) ? { "& .MuiOutlinedInput-notchedOutline": { borderColor: t.primary, borderWidth: 2 } } : {});
  const set = (k: K) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((p) => ({ ...p, [k]: e.target.value }));
    setErrors((p) => { const n = { ...p }; delete n[k]; return n; });
  };

  async function submit() {
    setBusy(true); setError(null);
    const { ok, data } = await postJson(`/api/requests/${sr.requestId}/resubmit`, { ...f, quantity: Number(f.quantity) });
    setBusy(false);
    if (!ok) { setErrors(data.fields ?? {}); setError(data.error ?? "Something went wrong"); return; }
    router.push(`/requester/requests/${sr.requestId}`);
    router.refresh();
  }

  return (
    <>
      <PageHeader
        back={{ href: `/requester/requests/${sr.requestId}`, label: sr.requestId }}
        title={`Revise ${sr.requestId} · ${sr.hardwareType}`}
        chips={<ToneChip label="Round 2 of 2" tone="warning" size="medium" />}
      />
      <Stack gap={2} sx={{ mb: 3 }}>
        <SectionCard tone="info" dense>
          <Typography variant="caption" color="text.secondary">{sr.lastReturnBy ?? sr.hodName} returned this request · {fmtDateTime(sr.lastReturnAt)}</Typography>
          <Typography variant="body1" sx={{ mt: 0.5 }}>“{sr.lastReturnComment}”</Typography>
        </SectionCard>
        <InfoNote tone="warning" icon="warning">If the HOD returns it again, the request is cancelled. A returned request can't be withdrawn.</InfoNote>
      </Stack>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 3, alignItems: "start" }}>
        <Stack gap={3}>
          <SectionCard title="Organisation" icon="apartment" dense>
            <Typography variant="body2" color="text.secondary">
              {sr.companyName} · {sr.businessUnit} · {sr.country} · {sr.departmentName} · Cost centre {sr.costCentre} · {sr.requestType} · HOD {sr.hodName}
            </Typography>
          </SectionCard>
          <SectionCard title="Item and delivery" icon="devices">
            <Stack gap={2}>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 2 }}>
                <TextField select label="Hardware type" required value={f.hardwareType} onChange={set("hardwareType")} sx={changedSx("hardwareType")} error={!!errors.hardwareType}
                  helperText={helper("hardwareType", "Placeholder price per unit. IT Procurement picks the exact model.")}>
                  {hardware.map((h) => <MenuItem key={h.hardwareType} value={h.hardwareType}>{h.hardwareType} | {money(h.placeholderUnitPrice)}</MenuItem>)}
                </TextField>
                <TextField label="Quantity" required type="number" value={f.quantity} onChange={set("quantity")} sx={changedSx("quantity")} error={!!errors.quantity}
                  slotProps={{ htmlInput: { min: 1, step: 1 } }} helperText={helper("quantity", "One per team member")} />
              </Box>
              <TextField label="Requested for (emails)" required value={f.requestedFor} onChange={set("requestedFor")} sx={changedSx("requestedFor")} error={!!errors.requestedFor} helperText={helper("requestedFor", "Comma-separated emails")} />
              <TextField label="Description (optional)" multiline minRows={2} value={f.description} onChange={set("description")} sx={changedSx("description")} error={!!errors.description}
                slotProps={{ htmlInput: { maxLength: 1000 } }} helperText={helper("description", "Optional. Extra detail for IT Procurement and your HOD.")} />
              <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr)", gap: 2 }}>
                <TextField label="Delivery address" required value={f.deliveryAddress} onChange={set("deliveryAddress")} sx={changedSx("deliveryAddress")} error={!!errors.deliveryAddress} helperText={helper("deliveryAddress")} />
                <TextField label="Needed by" required type="date" value={f.neededBy} onChange={set("neededBy")} sx={changedSx("neededBy")} error={!!errors.neededBy}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: minDate } }} helperText={helper("neededBy", "Later than today")} />
              </Box>
              <TextField label="Justification" required multiline minRows={3} value={f.justification} onChange={set("justification")} sx={changedSx("justification")} error={!!errors.justification} helperText={helper("justification", "Why the items are needed")} />
            </Stack>
          </SectionCard>
          {!taskOpen && <InfoNote>Opus hasn't opened the revision task yet. Refresh in a moment.</InfoNote>}
          <Stack direction="row" justifyContent="flex-end" gap={1.5}>
            <Button variant="text" href={`/requester/requests/${sr.requestId}`}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={busy || !taskOpen} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Icon name="send" size={18} />}>Resubmit to HOD</Button>
          </Stack>
        </Stack>
        <Stack gap={2} sx={{ position: "sticky", top: 88 }}>
          <SectionCard title="Changes since round 1" icon="difference" dense>
            {changed.length === 0 && !estChanged ? (
              <Typography variant="body2" color="text.secondary">No changes yet. Edit the fields the HOD asked about.</Typography>
            ) : (
              <Stack gap={1.25} component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
                {changed.map((k) => (
                  <Box component="li" key={k}>
                    <Typography variant="caption" color="text.secondary">{LABELS[k]}</Typography>
                    <Typography variant="body2">
                      {LONG.includes(k) ? "Rewritten" : <><s>{display(k, orig[k])}</s> → <strong>{display(k, f[k])}</strong></>}
                    </Typography>
                  </Box>
                ))}
                {estChanged && (
                  <Box component="li">
                    <Typography variant="caption" color="text.secondary">Estimated cost</Typography>
                    <Typography variant="body2"><s>{money(sr.estimatedTotal)}</s> → <strong>{money(newEst)}</strong></Typography>
                  </Box>
                )}
              </Stack>
            )}
          </SectionCard>
          <InfoNote icon="forward">The resubmitted request goes straight back to {sr.hodName}. It isn't checked by the AI agent again.</InfoNote>
        </Stack>
      </Box>
    </>
  );
}
