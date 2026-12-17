"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert, Box, Button, Checkbox, CircularProgress, Divider, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, useTheme,
} from "@mui/material";
import Icon from "../Icon";
import EmailDraftEditor from "../EmailDraftEditor";
import { InfoNote, KeyValueGrid, PageHeader, SectionCard, SimulationBar, ToneChip, postJson } from "../ui";
import StatusChip from "../StatusChip";
import type { ServiceRequest } from "@/lib/types";
import { fmtDate, fmtDateTime, money } from "@/lib/format";

export interface VendorRow { vendorId: string; vendorName: string; vendorEmail: string; priority: number; avgReply: string; lastQuote: string }

/**
 * P2 · Select vendors for RFQ (spec 05). The RFQ email starts from Opus's draft (or the portal's
 * standard draft when Opus sent none) and can be edited; it is sent to Opus with the selected vendors.
 */
export default function SelectVendors({
  sr, category, vendors, defaultDeadline, minDeadline, taskOpen, opusDraftHtml, standardDraftHtml, simulated,
}: {
  sr: ServiceRequest; category: string; vendors: VendorRow[]; defaultDeadline: string; minDeadline: string;
  taskOpen: boolean; opusDraftHtml: string; standardDraftHtml: string; simulated: boolean;
}) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  const [selected, setSelected] = useState<string[]>(vendors.slice(0, 3).map((v) => v.vendorId));
  const [deadline, setDeadline] = useState(defaultDeadline); // YYYY-MM-DDTHH:mm, MYT wall time
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const hasOpusDraft = !!opusDraftHtml;
  const [draft, setDraft] = useState("");
  const [edited, setEdited] = useState(false);
  const draftHasText = draft.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;

  const deadlineIso = deadline ? `${deadline}:00+08:00` : "";
  const d = deadlineIso ? new Date(deadlineIso) : null;
  const valid = d && !isNaN(d.getTime());
  const reminderIso = valid ? `${new Date(d!.getTime() - 24 * 3600_000 + 8 * 3600_000).toISOString().slice(0, 10)}T09:00:00+08:00` : "";
  const toggle = (id: string) => setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function send() {
    setBusy(true); setErr(null);
    const { ok, data } = await postJson(`/api/requests/${sr.requestId}/rfq`, { vendorIds: selected, quoteDeadline: deadlineIso, emailDraft: draft });
    setBusy(false);
    if (!ok) { setErr(data.error ?? "Something went wrong"); return; }
    router.push(`/itp/requests/${sr.requestId}/rfq`);
    router.refresh();
  }

  return (
    <>
      <PageHeader
        back={{ href: "/itp/rfqs", label: "RFQs" }}
        title={`Select vendors · ${sr.requestId}`}
        chips={taskOpen ? <ToneChip label="Select vendors" tone="primary" size="medium" /> : <StatusChip status={sr.status} role="itp" size="medium" />}
      />
      {!taskOpen && simulated && sr.status === "RFQ_DRAFTING" && (
        <SimulationBar srId={sr.requestId} actions={[{ action: "advance", label: "Run Email RFQ Generator", icon: "auto_awesome" }]} />
      )}
      {!taskOpen && (
        <Box sx={{ mb: 2 }}><InfoNote tone="tertiary" icon="auto_awesome">Opus is drafting the RFQ email. Refresh in a moment.</InfoNote></Box>
      )}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: taskOpen ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)" }, gap: 3, alignItems: "start" }}>
        <Stack gap={3}>
          <SectionCard title="Request" icon="description" dense>
            <KeyValueGrid items={[
              { label: "Item", value: `${sr.hardwareType} × ${sr.quantity}` },
              { label: "Placeholder price", value: `${money(sr.placeholderUnitPrice)} each · ${money(sr.estimatedTotal)} total` },
              { label: "Requester", value: `${sr.requesterName} · ${sr.departmentName}` },
              { label: "Approval", value: `Approved by ${sr.hodName}${sr.hodApprovedAt ? ", " + fmtDate(sr.hodApprovedAt).replace(/ \d{4}$/, "") : ""}` },
              { label: "Needed by", value: fmtDate(sr.neededBy) },
              ...(sr.description ? [{ label: "Description", value: sr.description, full: true }] : []),
            ]} />
          </SectionCard>
          <SectionCard title={`Registered vendors · ${category}`} icon="storefront" id="vendors-h">
            <Table size="small" aria-labelledby="vendors-h">
              <TableHead>
                <TableRow><TableCell padding="checkbox">Send</TableCell><TableCell>Priority</TableCell><TableCell>Vendor</TableCell><TableCell>Average reply</TableCell><TableCell>Last quote</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {vendors.map((v) => {
                  const on = selected.includes(v.vendorId);
                  return (
                    <TableRow key={v.vendorId} hover={taskOpen} selected={on} onClick={() => taskOpen && toggle(v.vendorId)} sx={{ cursor: taskOpen ? "pointer" : "default", "&.Mui-selected": { bgcolor: t.primaryContainer + "66" } }}>
                      <TableCell padding="checkbox">
                        <Checkbox checked={on} disabled={!taskOpen} onClick={(e) => e.stopPropagation()} onChange={() => toggle(v.vendorId)} slotProps={{ input: { "aria-label": `Send RFQ to ${v.vendorName}` } }} />
                      </TableCell>
                      <TableCell>{v.priority}</TableCell>
                      <TableCell><Typography variant="body2" sx={{ fontWeight: 500 }}>{v.vendorName}</Typography><Typography variant="caption" color="text.secondary">{v.vendorId} · {v.vendorEmail}</Typography></TableCell>
                      <TableCell>{v.avgReply}</TableCell>
                      <TableCell>{v.lastQuote}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Box sx={{ mt: 2 }}><InfoNote>Only registered vendors are listed. Adding a new vendor is outside this demo.</InfoNote></Box>
          </SectionCard>
        </Stack>
        {taskOpen && (
        <Stack gap={3}>
          <SectionCard title="RFQ email" icon="mail" id="email-h">
            <Stack gap={2}>
              <TextField label="Quote deadline (MYT)" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: minDeadline } }}
                helperText={valid ? `${fmtDateTime(deadlineIso)}` : "Choose a date and time"} />
              {valid && (
                <Stack direction="row" gap={1} sx={{ color: t.onSurfaceVariant }}>
                  <Icon name="schedule" size={18} />
                  <Typography variant="body2">Opus sends a reminder on {fmtDateTime(reminderIso)} to vendors who haven't replied.</Typography>
                </Stack>
              )}
              <Divider />
              {!hasOpusDraft && (
                <InfoNote>Opus didn't draft this email. A standard RFQ email is filled in; edit it as needed.</InfoNote>
              )}
              <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                <Typography variant="caption" color="text.secondary">To: {selected.length} vendor{selected.length === 1 ? "" : "s"}, one email each</Typography>
                {edited && <ToneChip label="Edited" tone="secondary" />}
              </Stack>
              <EmailDraftEditor
                id="rfq-email"
                label="Email draft"
                initialHtml={hasOpusDraft ? opusDraftHtml : standardDraftHtml}
                resetLabel={hasOpusDraft ? "Reset to Opus draft" : "Reset to standard draft"}
                onChange={setDraft}
                onEditedChange={setEdited}
                disabled={busy}
              />
              <Typography id="rfq-email-help" variant="caption" color="text.secondary">
                Sent to each vendor as written. Prices, budgets and internal comments must not be added.
              </Typography>
            </Stack>
          </SectionCard>
          {err && <Alert severity="error">{err}</Alert>}
          <Button variant="contained" size="large" onClick={send} disabled={busy || selected.length === 0 || !valid || !draftHasText}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Icon name="send" size={18} />}>
            Send RFQ to {selected.length} vendor{selected.length === 1 ? "" : "s"}
          </Button>
        </Stack>
        )}
      </Box>
    </>
  );
}
