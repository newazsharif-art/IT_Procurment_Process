"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Box, Button, CircularProgress, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from "@mui/material";
import Icon from "../Icon";
import { CountCards, PageHeader, RefreshButton, SectionCard, type CardData } from "../ui";
import StatusChip from "../StatusChip";
import type { SrStatus } from "@/lib/types";

export interface QueueRowData { id: string; item: string; requester: string; department: string; status: SrStatus; stage: string; since: string; action: { label: string; href: string } }
export interface ApprovedPoRow { poId: string; requestId: string; vendor: string; total: string; approvedAt: string }

function SimStep({ srId, label }: { srId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Tooltip title="Simulated Opus: run the AI agent step now">
      <Button size="small" variant="outlined" disabled={busy} startIcon={busy ? <CircularProgress size={14} /> : <Icon name="science" size={16} />}
        onClick={async () => {
          setBusy(true);
          await fetch("/api/demo/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId: srId, action: "advance" }) });
          setBusy(false);
          router.refresh();
        }}>
        {label}
      </Button>
    </Tooltip>
  );
}

export default function WorkQueue({ title, subtitle, cards, rows, simulated, approved }: { title: string; subtitle: string; cards: CardData[]; rows: QueueRowData[]; simulated: boolean; approved?: ApprovedPoRow[] }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} actions={<RefreshButton />} />
      <CountCards cards={cards} />
      <SectionCard dense>
        <TableContainer>
          <Table aria-label={title}>
            <TableHead>
              <TableRow>
                <TableCell>Request</TableCell><TableCell>Requester</TableCell><TableCell>Stage</TableCell><TableCell>Since / due</TableCell><TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={5}><Typography variant="body2" color="text.secondary">Nothing here right now.</Typography></TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.id} hover>
                  <TableCell><Typography variant="h6" component="span" sx={{ display: "block" }}>{r.id}</Typography><Typography variant="body2" color="text.secondary">{r.item}</Typography></TableCell>
                  <TableCell><Typography variant="body2">{r.requester}</Typography><Typography variant="caption" color="text.secondary">{r.department}</Typography></TableCell>
                  <TableCell>
                    <Stack gap={0.5} alignItems="flex-start">
                      <StatusChip status={r.status} role="itp" />
                      <Typography variant="body2" color="text.secondary">{r.stage}</Typography>
                    </Stack>
                  </TableCell>
                  <TableCell><Typography variant="body2">{r.since}</Typography></TableCell>
                  <TableCell align="right">
                    <Stack direction="row" gap={1} justifyContent="flex-end">
                      {simulated && (r.status === "SCORING" || r.status === "PO_DRAFTING" || r.status === "RFQ_DRAFTING") && <SimStep srId={r.id} label={r.status === "SCORING" ? "Score now" : r.status === "RFQ_DRAFTING" ? "Draft RFQ now" : "Draft PO now"} />}
                      <Button component={Link} href={r.action.href} size="small" variant={["Select vendors", "Choose vendor", "Review PO"].includes(r.action.label) ? "contained" : "text"}>{r.action.label}</Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </SectionCard>
      {approved && (
        <Box sx={{ mt: 3 }}>
        <SectionCard title="Approved POs" icon="task_alt" id="approved-h">
          <Table aria-label="Approved POs" size="small">
            <TableHead><TableRow><TableCell>PO</TableCell><TableCell>Vendor</TableCell><TableCell align="right">Total</TableCell><TableCell>Approved</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {approved.length === 0 && <TableRow><TableCell colSpan={5}>No approved POs yet.</TableCell></TableRow>}
              {approved.map((p) => (
                <TableRow key={p.poId} hover>
                  <TableCell><Typography variant="h6" component="span" sx={{ display: "block" }}>{p.poId}</Typography><Typography variant="caption" color="text.secondary">{p.requestId}</Typography></TableCell>
                  <TableCell>{p.vendor}</TableCell>
                  <TableCell align="right">{p.total}</TableCell>
                  <TableCell>{p.approvedAt}</TableCell>
                  <TableCell align="right"><Button component={Link} href={`/itp/po/${p.poId}/pdf`} size="small" startIcon={<Icon name="picture_as_pdf" size={18} />}>PDF</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SectionCard>
        </Box>
      )}
    </>
  );
}
