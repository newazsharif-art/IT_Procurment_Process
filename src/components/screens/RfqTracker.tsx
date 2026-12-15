"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from "@mui/material";
import Icon from "../Icon";
import { InfoNote, LinkButton, PageHeader, RefreshButton, SectionCard, SimulationBar, ToneChip, postJson } from "../ui";
import StatusChip from "../StatusChip";
import type { Rfq, RfqVendor, ServiceRequest } from "@/lib/types";
import { fmtDateTime, timeLeft } from "@/lib/format";

export default function RfqTracker({ sr, rfq, vendors, simulated }: { sr: ServiceRequest; rfq: Rfq; vendors: RfqVendor[]; simulated: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const received = vendors.filter((v) => v.status === "RECEIVED");
  const waiting = vendors.filter((v) => v.status === "WAITING");
  const isOpen = sr.status === "WAITING_FOR_QUOTES";
  const reminderDue = new Date(rfq.reminderAt).getTime() > Date.now();

  async function close() {
    setBusy(true); setErr(null);
    const { ok, data } = await postJson(`/api/requests/${sr.requestId}/rfq/close`, {});
    setBusy(false); setOpen(false);
    if (!ok) { setErr(data.error ?? "Something went wrong"); return; }
    router.refresh();
  }

  const cards = [
    { label: "Replies", value: `${received.length} of ${vendors.length}`, sub: waiting.length ? `${waiting.length} waiting` : "All vendors replied", icon: "mark_email_read" },
    { label: "Quote deadline", value: fmtDateTime(rfq.quoteDeadline), sub: rfq.closedAt ? `Closed ${fmtDateTime(rfq.closedAt)}` : timeLeft(rfq.quoteDeadline), icon: "event" },
    {
      label: "Next reminder",
      value: isOpen && reminderDue && waiting.length ? fmtDateTime(rfq.reminderAt) : "None scheduled",
      sub: isOpen && reminderDue && waiting.length ? `Opus Scheduler, to ${waiting.length} vendor${waiting.length === 1 ? "" : "s"}` : vendors.some((v) => v.remindersSent) ? "Reminder already sent" : "—",
      icon: "notifications",
    },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/itp/rfqs", label: "RFQs" }}
        title={`RFQ · ${sr.requestId} · ${sr.hardwareType} × ${sr.quantity}`}
        chips={<StatusChip status={sr.status} role="itp" size="medium" />}
        subtitle={`${rfq.rfqId} · sent ${fmtDateTime(rfq.sentAt)} by ${rfq.selectedBy} · subject “${rfq.emailSubject}”`}
        actions={
          <>
            <RefreshButton />
            {isOpen && <Button variant="contained" onClick={() => setOpen(true)} startIcon={<Icon name="stop_circle" size={18} />}>Close RFQ now and score</Button>}
            {["SCORES_READY", "PO_DRAFTING", "PO_FIRST_REVIEW", "PO_WITH_HOD", "PO_SECOND_REVIEW", "COMPLETED"].includes(sr.status) && <LinkButton href={`/itp/requests/${sr.requestId}/quotations`} icon="request_quote">Quotations</LinkButton>}
          </>
        }
      />
      {simulated && isOpen && (
        <SimulationBar srId={sr.requestId} actions={[
          ...(waiting.length ? [{ action: "vendor-reply" as const, label: "Simulate next vendor reply", icon: "mark_email_unread" }] : []),
          ...(waiting.length ? [{ action: "reminder" as const, label: "Send reminder now", icon: "notifications_active" }] : []),
        ]} />
      )}
      {simulated && sr.status === "SCORING" && (
        <SimulationBar srId={sr.requestId} actions={[{ action: "advance", label: "Run AI scoring", icon: "auto_awesome" }]} />
      )}
      {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 2, mb: 3 }}>
        {cards.map((c) => (
          <Card key={c.label}>
            <CardContent>
              <Typography variant="body2" color="text.secondary" sx={{ display: "flex", gap: 1, alignItems: "center" }}><Icon name={c.icon} size={18} />{c.label}</Typography>
              <Typography variant="h4" component="p" sx={{ mt: 1 }}>{c.value}</Typography>
              <Typography variant="body2" color="text.secondary">{c.sub}</Typography>
            </CardContent>
          </Card>
        ))}
      </Box>
      <SectionCard title="Vendors" icon="storefront" id="rfqv-h">
        <Table aria-labelledby="rfqv-h">
          <TableHead>
            <TableRow><TableCell>Vendor</TableCell><TableCell>Status</TableCell><TableCell>Received</TableCell><TableCell>Quotation</TableCell><TableCell>Reminders</TableCell></TableRow>
          </TableHead>
          <TableBody>
            {vendors.map((v) => (
              <TableRow key={v.vendorId}>
                <TableCell><Typography variant="body2" sx={{ fontWeight: 500 }}>{v.vendorName}</Typography><Typography variant="caption" color="text.secondary">{v.vendorEmail}</Typography></TableCell>
                <TableCell>{v.status === "RECEIVED" ? <ToneChip label="Quote received" tone="success" /> : <ToneChip label={isOpen ? "Waiting" : "No reply"} tone={isOpen ? "warning" : "neutral"} />}</TableCell>
                <TableCell>{v.receivedAt ? fmtDateTime(v.receivedAt) : "—"}{v.afterReminder && <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>after reminder</Typography>}</TableCell>
                <TableCell>{v.attachmentName ? <><Typography variant="body2" sx={{ display: "flex", alignItems: "center", gap: 0.5 }}><Icon name="attach_file" size={16} />{v.attachmentName}</Typography><Typography variant="caption" color="text.secondary">{v.optionCount} option{v.optionCount === 1 ? "" : "s"}</Typography></> : "—"}</TableCell>
                <TableCell>{v.remindersSent ? `${v.remindersSent} sent` : v.status === "WAITING" && isOpen && reminderDue ? "1 scheduled" : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Box sx={{ mt: 2 }}>
          <InfoNote icon="auto_awesome" tone="tertiary">When the deadline passes, or all vendors have replied, the AI agent reads every quotation and scores it. You'll find the scores in Quotations.</InfoNote>
        </Box>
      </SectionCard>
      <Dialog open={open} onClose={() => setOpen(false)} aria-labelledby="close-rfq-title">
        <DialogTitle id="close-rfq-title">Close the RFQ now?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {received.length} of {vendors.length} vendors have replied. Closing stops collecting replies{waiting.length ? `, so ${waiting.map((w) => w.vendorName).join(", ")} won't be included` : ""}. The AI agent then scores the quotations.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Keep open</Button>
          <Button variant="contained" onClick={close} disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>Close RFQ and score</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
