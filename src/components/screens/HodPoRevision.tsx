"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography, useTheme, type SxProps, type Theme } from "@mui/material";
import Icon from "../Icon";
import { InfoNote, KeyValueGrid, LinkButton, PageHeader, SectionCard, ToneChip, postJson } from "../ui";
import type { PurchaseOrder, ServiceRequest } from "@/lib/types";
import { fmtDate, fmtDateTime, moneyPo } from "@/lib/format";
import { accountAssignmentLabel } from "@/lib/rules";

/** `taskOpen`: Opus's "Purchase Order Revision" task is open; sending the revision completes it (spec 08). */
export default function HodPoRevision({ po, sr, minDate, taskOpen }: { po: PurchaseOrder; sr: ServiceRequest; minDate: string; taskOpen: boolean }) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  const withHod = sr.status === "PO_WITH_HOD";
  const editable = withHod && taskOpen;
  const [f, setF] = useState({ deliveryAddress: po.deliveryAddress, neededBy: po.neededBy, justification: po.justification, comment: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = (k: "deliveryAddress" | "neededBy" | "justification") => f[k].trim() !== po[k].trim();
  const sx = (k: "deliveryAddress" | "neededBy" | "justification"): SxProps<Theme> => (changed(k) ? { "& .MuiOutlinedInput-notchedOutline": { borderColor: t.primary, borderWidth: 2 } } : {});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((p) => ({ ...p, [k]: e.target.value }));
    setErrors((p) => { const n = { ...p }; delete n[k]; return n; });
  };

  async function send() {
    setBusy(true); setErr(null);
    const { ok, data } = await postJson(`/api/po/${po.poId}/revision`, f);
    setBusy(false);
    if (!ok) { setErrors(data.fields ?? {}); setErr(data.error ?? "Something went wrong"); return; }
    router.push("/hod/approvals?tab=po");
    router.refresh();
  }

  return (
    <>
      <PageHeader
        back={{ href: "/hod/approvals?tab=po", label: "PO revisions" }}
        title={`${withHod ? "Revise " : ""}${po.poId} · ${sr.hardwareType} × ${po.quantity}`}
        chips={<ToneChip label={withHod ? "Revision requested" : po.status === "APPROVED" ? "PO approved" : po.status === "CANCELLED" ? "PO cancelled" : "With IT Procurement"} tone={withHod ? "warning" : po.status === "APPROVED" ? "success" : po.status === "CANCELLED" ? "error" : "secondary"} size="medium" />}
        actions={po.status === "APPROVED" ? <LinkButton href={`/itp/po/${po.poId}/pdf`} icon="picture_as_pdf">View PO PDF</LinkButton> : undefined}
      />
      {po.itpComment && (
        <Box sx={{ mb: 3 }}>
          <SectionCard tone="info" dense>
            <Typography variant="caption" color="text.secondary">{po.itpCommentBy}, IT Procurement · {fmtDateTime(po.itpCommentAt)}</Typography>
            <Typography variant="body1" sx={{ mt: 0.5 }}>“{po.itpComment}”</Typography>
          </SectionCard>
        </Box>
      )}
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 3, alignItems: "start" }}>
        <SectionCard title="PO details" icon="lock" id="po-h">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Set by IT Procurement. You can't change these.</Typography>
          <KeyValueGrid items={[
            { label: "Vendor", value: `${po.vendorName} · ${po.vendorId}`, full: true },
            { label: "Item", value: po.itemDetails, full: true },
            { label: "Quantity", value: String(po.quantity) },
            { label: "Unit price", value: moneyPo(po.unitPrice) },
            { label: "Total (excl. SST)", value: moneyPo(po.subtotal) },
            { label: "Account assignment", value: accountAssignmentLabel(po.accountAssignment) },
            { label: "Material code", value: po.materialCode },
            { label: "Request", value: `${sr.requestId} · ${sr.requesterName}` },
          ]} />
        </SectionCard>
        <SectionCard title="Your revision" icon="edit" id="rev-h">
          {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
          {editable ? (
            <Stack component="form" noValidate gap={2} onSubmit={(e) => { e.preventDefault(); send(); }}>
              <TextField label="Delivery address" required value={f.deliveryAddress} onChange={set("deliveryAddress")} sx={sx("deliveryAddress")}
                error={!!errors.deliveryAddress} helperText={errors.deliveryAddress ?? (changed("deliveryAddress") ? `Changed from ${po.deliveryAddress}` : undefined)} />
              <TextField label="Needed by" required type="date" value={f.neededBy} onChange={set("neededBy")} sx={sx("neededBy")}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: minDate } }}
                error={!!errors.neededBy} helperText={errors.neededBy ?? (changed("neededBy") ? `Changed from ${fmtDate(po.neededBy)}` : undefined)} />
              <TextField label="Justification" required multiline minRows={3} value={f.justification} onChange={set("justification")} sx={sx("justification")}
                error={!!errors.justification} helperText={errors.justification ?? (changed("justification") ? "Changed" : undefined)} />
              <TextField label="Comment to IT Procurement" multiline minRows={2} value={f.comment} onChange={set("comment")} />
              <InfoNote>IT Procurement then approves or cancels the PO.</InfoNote>
              <Stack direction="row" justifyContent="flex-end">
                <Button type="submit" variant="contained" disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Icon name="send" size={18} />}>Send to IT Procurement</Button>
              </Stack>
            </Stack>
          ) : (
            <Stack gap={2}>
              <KeyValueGrid columns={1} items={[
                { label: "Delivery address", value: po.deliveryAddress },
                { label: "Needed by", value: fmtDate(po.neededBy) },
                { label: "Justification", value: po.justification },
                ...(po.hodComment ? [{ label: "Your comment", value: po.hodComment }] : []),
              ]} />
              <InfoNote>{withHod ? "Opus hasn't opened the PO revision yet. Refresh in a moment." : "This PO isn't waiting for your revision."}</InfoNote>
            </Stack>
          )}
        </SectionCard>
      </Box>
    </>
  );
}
