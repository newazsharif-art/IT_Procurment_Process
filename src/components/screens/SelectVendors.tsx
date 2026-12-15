"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert, Box, Button, Checkbox, CircularProgress, Divider, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, useTheme,
} from "@mui/material";
import Icon from "../Icon";
import { InfoNote, KeyValueGrid, PageHeader, SectionCard, ToneChip, postJson } from "../ui";
import type { ServiceRequest } from "@/lib/types";
import { fmtDate, fmtDateTime, money } from "@/lib/format";

export interface VendorRow { vendorId: string; vendorName: string; vendorEmail: string; priority: number; avgReply: string; lastQuote: string }

export default function SelectVendors({ sr, category, vendors, defaultDeadline, minDeadline }: { sr: ServiceRequest; category: string; vendors: VendorRow[]; defaultDeadline: string; minDeadline: string }) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  const [selected, setSelected] = useState<string[]>(vendors.slice(0, 3).map((v) => v.vendorId));
  const [deadline, setDeadline] = useState(defaultDeadline); // YYYY-MM-DDTHH:mm, MYT wall time
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const deadlineIso = deadline ? `${deadline}:00+08:00` : "";
  const d = deadlineIso ? new Date(deadlineIso) : null;
  const valid = d && !isNaN(d.getTime());
  const reminderIso = valid ? `${new Date(d!.getTime() - 24 * 3600_000 + 8 * 3600_000).toISOString().slice(0, 10)}T09:00:00+08:00` : "";
  const subject = `[${sr.requestId}] RFQ – ${sr.hardwareType} × ${sr.quantity}`;
  const toggle = (id: string) => setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function send() {
    setBusy(true); setErr(null);
    const { ok, data } = await postJson(`/api/requests/${sr.requestId}/rfq`, { vendorIds: selected, quoteDeadline: deadlineIso });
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
        chips={<ToneChip label="Select vendors" tone="primary" size="medium" />}
      />
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 3, alignItems: "start" }}>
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
                    <TableRow key={v.vendorId} hover selected={on} onClick={() => toggle(v.vendorId)} sx={{ cursor: "pointer", "&.Mui-selected": { bgcolor: t.primaryContainer + "66" } }}>
                      <TableCell padding="checkbox">
                        <Checkbox checked={on} onClick={(e) => e.stopPropagation()} onChange={() => toggle(v.vendorId)} slotProps={{ input: { "aria-label": `Send RFQ to ${v.vendorName}` } }} />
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
        <Stack gap={3} sx={{ position: "sticky", top: 88 }}>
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
              <Box sx={{ bgcolor: t.surfaceContainer, borderRadius: 2, p: 2 }}>
                <Typography variant="caption" color="text.secondary">To: {selected.length} vendor{selected.length === 1 ? "" : "s"}, one email each</Typography>
                <Typography variant="body2" sx={{ fontWeight: 500, mt: 0.5 }}>Subject: {subject}</Typography>
                <Typography variant="body2" sx={{ mt: 1.5 }}>Dear vendor,</Typography>
                <Typography variant="body2" sx={{ mt: 1 }}>
                  Please quote for {sr.quantity} × {sr.hardwareType}{sr.description ? ` (${sr.description})` : ""}, delivered to {sr.deliveryAddress} by {fmtDate(sr.neededBy)}.
                  {valid ? ` Please reply by ${fmtDateTime(deadlineIso)}.` : ""} Include:
                </Typography>
                <Box component="ul" sx={{ my: 1, pl: 2.5, typography: "body2" }}>
                  <li>Unit price and currency</li><li>Quote validity</li><li>Stock available</li><li>Delivery lead time</li><li>Warranty and full specification</li>
                </Box>
                <Typography variant="body2">Keep the subject line when you reply.</Typography>
              </Box>
            </Stack>
          </SectionCard>
          {err && <Alert severity="error">{err}</Alert>}
          <Button variant="contained" size="large" onClick={send} disabled={busy || selected.length === 0 || !valid}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Icon name="send" size={18} />}>
            Send RFQ to {selected.length} vendor{selected.length === 1 ? "" : "s"}
          </Button>
        </Stack>
      </Box>
    </>
  );
}
