"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, MenuItem,
  Stack, TextField, Typography, useTheme, type SxProps, type Theme,
} from "@mui/material";
import Icon from "../Icon";
import { InfoNote, KeyValueGrid, LinkButton, PageHeader, SectionCard, ToneChip, postJson } from "../ui";
import type { PurchaseOrder, ServiceRequest, Vendor } from "@/lib/types";
import { accountAssignmentFor, accountAssignmentLabel, poTotals } from "@/lib/rules";
import { fmtDate, fmtDateTime, moneyPo } from "@/lib/format";

type Fields = {
  poType: string; companyCode: string; purchasingGroup: string; vendorId: string; plant: string; costCentre: string; materialCode: string;
  quantity: string; unitPrice: string; itemDetails: string; deliveryAddress: string; neededBy: string;
};

/** `taskOpen`: Opus's PO first-review task is open; deciding completes it (spec 07). */
export default function PoReview({ po, sr, vendors, taskOpen }: { po: PurchaseOrder; sr: ServiceRequest; vendors: Vendor[]; taskOpen: boolean }) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  // Specs 07 and 09: a review can be decided only once Opus has opened its off-platform task.
  const inSecond = sr.status === "PO_SECOND_REVIEW";
  const waitingForTask = (sr.status === "PO_FIRST_REVIEW" || inSecond) && !taskOpen;
  const first = sr.status === "PO_FIRST_REVIEW" && taskOpen;
  const second = inSecond && taskOpen;
  const editable = first || second;
  const init: Fields = {
    poType: po.poType, companyCode: po.companyCode, purchasingGroup: po.purchasingGroup, vendorId: po.vendorId, plant: po.plant,
    costCentre: po.costCentre, materialCode: po.materialCode, quantity: String(po.quantity), unitPrice: po.unitPrice.toFixed(2),
    itemDetails: po.itemDetails, deliveryAddress: po.deliveryAddress, neededBy: po.neededBy,
  };
  const [f, setF] = useState<Fields>(init);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [confirmCancel, setConfirmCancel] = useState(false);

  const qty = Math.floor(Number(f.quantity)) || 0;
  const price = Number(f.unitPrice) || 0;
  const totals = poTotals(qty, price);
  const acct = accountAssignmentFor(price);
  const hodChanged = (po.hodChangedFields || "").split(",").map((s) => s.trim()).filter(Boolean);
  const edited = (Object.keys(init) as (keyof Fields)[]).filter((k) => f[k] !== init[k]);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((p) => ({ ...p, [k]: e.target.value }));
    setFieldErr((p) => { const n = { ...p }; delete n[k]; return n; });
  };
  const mark = (k: keyof Fields): SxProps<Theme> =>
    edited.includes(k) || (second && hodChanged.includes(k)) ? { "& .MuiOutlinedInput-notchedOutline": { borderColor: t.primary, borderWidth: 2 } } : {};
  const helper = (k: keyof Fields, base?: string) => {
    if (fieldErr[k]) return fieldErr[k];
    if (second && hodChanged.includes(k) && po.beforeHod) {
      const before = (po.beforeHod as Record<string, string>)[k];
      return `Changed by ${sr.hodName} from ${k === "neededBy" ? fmtDate(before) : before}`;
    }
    if (edited.includes(k)) return "Edited by you";
    return base;
  };

  async function decide(decision: "APPROVE" | "SEND_TO_HOD" | "CANCEL") {
    if (decision === "SEND_TO_HOD" && !comment.trim()) { setFieldErr({ comment: "A comment to the HOD is required" }); return; }
    if (decision === "CANCEL" && !comment.trim()) { setConfirmCancel(false); setFieldErr({ comment: "Say why the PO is cancelled" }); return; }
    setBusy(decision); setErr(null); setConfirmCancel(false);
    const fields = { ...f, quantity: qty, unitPrice: price };
    const { ok, data } = await postJson(`/api/po/${po.poId}/review`, { decision, comment, fields });
    setBusy(null);
    if (!ok) { setErr(data.error ?? "Something went wrong"); setFieldErr(data.fields ?? {}); return; }
    if (decision === "APPROVE") router.push(`/itp/po/${po.poId}/pdf`);
    else router.push("/itp/purchase-orders");
    router.refresh();
  }

  const reviewChip = sr.status === "PO_FIRST_REVIEW" ? "First review" : inSecond ? "Second review" : po.status === "WITH_HOD" ? `With ${sr.hodName}` : po.status === "APPROVED" ? "Approved" : po.status === "CANCELLED" ? "Cancelled" : "Draft";
  const g3 = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 2 } as const;

  return (
    <>
      <PageHeader
        back={{ href: "/itp/purchase-orders", label: "Purchase orders" }}
        title={`${po.poId} · ${sr.requestId}`}
        chips={<><ToneChip label="Drafted by the AI agent" tone="tertiary" size="medium" /><ToneChip label={reviewChip} tone={po.status === "APPROVED" ? "success" : po.status === "CANCELLED" ? "error" : "secondary"} size="medium" /></>}
        subtitle={`${sr.hardwareType} × ${sr.quantity} for ${sr.requesterName}, ${sr.departmentName} · drafted ${fmtDateTime(po.draftedAt)}`}
        actions={po.status === "APPROVED" ? <LinkButton href={`/itp/po/${po.poId}/pdf`} icon="picture_as_pdf">View PDF</LinkButton> : undefined}
      />
      {inSecond && (
        <Box sx={{ mb: 3 }}>
          <SectionCard title={`Back from ${sr.hodName}`} icon="reply" tone="info" dense>
            <Typography variant="body1">“{po.hodComment || "No comment"}”</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {fmtDateTime(po.hodRevisedAt)} · {hodChanged.length ? `Changed: ${hodChanged.map((c) => c.replace(/([A-Z])/g, " $1").toLowerCase()).join(", ")}` : "No field changes"}
              {po.itpComment ? ` · your request: “${po.itpComment}”` : ""}
            </Typography>
            {hodChanged.includes("justification") && po.beforeHod && (
              <Typography variant="body2" sx={{ mt: 1 }}>Justification now: “{po.justification}”</Typography>
            )}
          </SectionCard>
        </Box>
      )}
      {waitingForTask && (
        <Box sx={{ mb: 3 }}><InfoNote>Opus hasn't opened the PO {inSecond ? "second review" : "review"} yet. Refresh in a moment.</InfoNote></Box>
      )}
      {po.status === "WITH_HOD" && (
        <Box sx={{ mb: 3 }}><InfoNote tone="warning" icon="schedule">Sent to {sr.hodName} for revision on {fmtDateTime(po.itpCommentAt)}: “{po.itpComment}”. You'll review it again when it comes back.</InfoNote></Box>
      )}
      {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 3, alignItems: "start" }}>
        <Stack gap={3}>
          <SectionCard title="PO fields" icon="edit_note" id="pof-h">
            {editable ? (
              <Stack gap={2}>
                <Box sx={g3}>
                  <TextField label="PO type" value={f.poType} onChange={set("poType")} sx={mark("poType")} helperText={helper("poType")} />
                  <TextField label="Company code" value={f.companyCode} onChange={set("companyCode")} sx={mark("companyCode")} helperText={helper("companyCode")} />
                  <TextField label="Purchasing group" value={f.purchasingGroup} onChange={set("purchasingGroup")} sx={mark("purchasingGroup")} helperText={helper("purchasingGroup")} />
                </Box>
                <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: 2 }}>
                  <TextField select label="Supplier" value={f.vendorId} onChange={set("vendorId")} sx={mark("vendorId")} helperText={helper("vendorId", "Registered vendors only")} error={!!fieldErr.vendorId}>
                    {vendors.map((v) => <MenuItem key={v.vendorId} value={v.vendorId}>{v.vendorName} · {v.vendorId}</MenuItem>)}
                  </TextField>
                  <TextField label="Plant" value={f.plant} onChange={set("plant")} sx={mark("plant")} helperText={helper("plant")} />
                </Box>
                <Box sx={g3}>
                  <TextField label="Account assignment" value={accountAssignmentLabel(acct)} slotProps={{ input: { readOnly: true } }}
                    helperText={acct === "ASSET" ? "Asset: unit price RM 1,000 or more" : "Cost centre: unit price under RM 1,000"} />
                  <TextField label="Cost centre" value={f.costCentre} onChange={set("costCentre")} sx={mark("costCentre")} helperText={helper("costCentre")} />
                  <TextField label="Material code" value={f.materialCode} onChange={set("materialCode")} sx={mark("materialCode")} helperText={helper("materialCode")} />
                </Box>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 2 }}>
                  <TextField label="Quantity" type="number" value={f.quantity} onChange={set("quantity")} sx={mark("quantity")} error={!!fieldErr.quantity} helperText={helper("quantity")} slotProps={{ htmlInput: { min: 1, step: 1 } }} />
                  <TextField label="Unit price (RM)" type="number" value={f.unitPrice} onChange={set("unitPrice")} sx={mark("unitPrice")} error={!!fieldErr.unitPrice} helperText={helper("unitPrice")} slotProps={{ htmlInput: { min: 0, step: 0.01 } }} />
                </Box>
                <TextField label="Item details" multiline minRows={2} value={f.itemDetails} onChange={set("itemDetails")} sx={mark("itemDetails")} helperText={helper("itemDetails")} />
                <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: 2 }}>
                  <TextField label="Delivery address" value={f.deliveryAddress} onChange={set("deliveryAddress")} sx={mark("deliveryAddress")} helperText={helper("deliveryAddress")} />
                  <TextField label="Needed by" type="date" value={f.neededBy} onChange={set("neededBy")} sx={mark("neededBy")} error={!!fieldErr.neededBy} helperText={helper("neededBy")} slotProps={{ inputLabel: { shrink: true } }} />
                </Box>
              </Stack>
            ) : (
              <KeyValueGrid columns={3} items={[
                { label: "PO type", value: po.poType }, { label: "Company code", value: po.companyCode }, { label: "Purchasing group", value: po.purchasingGroup },
                { label: "Supplier", value: `${po.vendorName} · ${po.vendorId}` }, { label: "Plant", value: po.plant }, { label: "Account assignment", value: accountAssignmentLabel(po.accountAssignment) },
                { label: "Cost centre", value: po.costCentre }, { label: "Material code", value: po.materialCode }, { label: "Quantity", value: String(po.quantity) },
                { label: "Unit price", value: moneyPo(po.unitPrice) }, { label: "Delivery address", value: po.deliveryAddress }, { label: "Needed by", value: fmtDate(po.neededBy) },
                { label: "Item details", value: po.itemDetails, full: true },
              ]} />
            )}
            <Divider sx={{ my: 2 }} />
            <Stack direction="row" gap={1} alignItems="center">
              <Icon name="attach_file" size={18} />
              <Typography variant="body2">Quotation {po.quotationRef} · {po.attachmentName} · valid until {fmtDate(po.quotationValidUntil)}</Typography>
            </Stack>
          </SectionCard>

          {first && (
            <SectionCard title="Your decision · first review" icon="gavel" id="dec-h">
              <TextField label="Comment" multiline minRows={2} value={comment} onChange={(e) => { setComment(e.target.value); setFieldErr({}); }}
                error={!!fieldErr.comment} helperText={fieldErr.comment ?? `Required if you send it to ${sr.hodName}. Optional when you approve. The HOD can change only delivery address, needed by and justification.`} />
              <Stack direction="row" justifyContent="flex-end" gap={1} sx={{ mt: 2 }}>
                <Button variant="text" onClick={() => decide("SEND_TO_HOD")} disabled={!!busy} startIcon={busy === "SEND_TO_HOD" ? <CircularProgress size={16} /> : <Icon name="forward" size={18} />}>Send to HOD for revision</Button>
                <Button variant="contained" onClick={() => decide("APPROVE")} disabled={!!busy} startIcon={busy === "APPROVE" ? <CircularProgress size={16} color="inherit" /> : <Icon name="task_alt" size={18} />}>Approve PO</Button>
              </Stack>
            </SectionCard>
          )}
          {second && (
            <SectionCard title="Your decision · second review" icon="gavel" id="dec-h">
              <TextField label="Comment" multiline minRows={2} value={comment} onChange={(e) => { setComment(e.target.value); setFieldErr({}); }}
                error={!!fieldErr.comment} helperText={fieldErr.comment ?? "Required if you cancel the PO. Optional when you approve."} />
              <Stack direction="row" justifyContent="flex-end" gap={1} sx={{ mt: 2 }}>
                <Button variant="text" color="error" onClick={() => { if (!comment.trim()) { setFieldErr({ comment: "Say why the PO is cancelled" }); return; } setConfirmCancel(true); }} disabled={!!busy} startIcon={busy === "CANCEL" ? <CircularProgress size={16} /> : <Icon name="cancel" size={18} />}>Cancel PO</Button>
                <Button variant="contained" onClick={() => decide("APPROVE")} disabled={!!busy} startIcon={busy === "APPROVE" ? <CircularProgress size={16} color="inherit" /> : <Icon name="task_alt" size={18} />}>Approve PO</Button>
              </Stack>
            </SectionCard>
          )}
        </Stack>

        <Stack gap={2} sx={{ position: "sticky", top: 88 }}>
          <SectionCard title="PO total" icon="payments" tone="primary" dense>
            <Stack gap={0.75}>
              <Stack direction="row" justifyContent="space-between"><Typography variant="body2">{editable ? qty : po.quantity} × {moneyPo(editable ? price : po.unitPrice)}</Typography><Typography variant="body2">{moneyPo(editable ? totals.subtotal : po.subtotal)}</Typography></Stack>
              <Stack direction="row" justifyContent="space-between"><Typography variant="body2">SST 8%</Typography><Typography variant="body2">{moneyPo(editable ? totals.sst : po.sst)}</Typography></Stack>
              <Divider sx={{ borderColor: t.onPrimaryContainer, opacity: 0.25 }} />
              <Stack direction="row" justifyContent="space-between"><Typography variant="h5" component="p">Total</Typography><Typography variant="h5" component="p">{moneyPo(editable ? totals.total : po.total)}</Typography></Stack>
            </Stack>
          </SectionCard>
          <SectionCard title="How the AI agent filled this" icon="auto_awesome" tone="tertiary" dense>
            <Typography variant="body2" sx={{ mb: 1 }}>Source: {sr.requestId} and the chosen quote {po.quotationRef} from {po.vendorName}.</Typography>
            <Stack component="ul" gap={0.5} sx={{ m: 0, p: 0, listStyle: "none" }}>
              {po.aiChecks.split("\n").filter(Boolean).map((c) => (
                <Stack component="li" key={c} direction="row" gap={1}><Icon name="check_circle" size={18} /><Typography variant="body2">{c}</Typography></Stack>
              ))}
            </Stack>
          </SectionCard>
          {first && <InfoNote>There is no reject in the first review. Approve the PO (with any edits) or send it to the HOD.</InfoNote>}
          {editable && edited.length > 0 && <InfoNote tone="warning" icon="edit">You edited {edited.length} field{edited.length > 1 ? "s" : ""}. Edits are saved when you decide.</InfoNote>}
        </Stack>
      </Box>
      <Dialog open={confirmCancel} onClose={() => setConfirmCancel(false)} aria-labelledby="cancel-po-title">
        <DialogTitle id="cancel-po-title">Cancel {po.poId}?</DialogTitle>
        <DialogContent><DialogContentText>The PO and request {sr.requestId} will be cancelled. This can't be undone.</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmCancel(false)}>Keep PO</Button>
          <Button color="error" variant="contained" onClick={() => decide("CANCEL")}>Cancel PO</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
