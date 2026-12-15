"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Typography } from "@mui/material";
import Icon from "../Icon";
import { InfoNote, PageHeader, RefreshButton, SectionCard, ToneChip } from "../ui";
import type { ChipTone } from "@/lib/rules";

export interface SrRow { id: string; item: string; requester: string; department: string; estimate: string; ai: { label: string; tone: ChipTone | "neutral" }; round: string; final: boolean; received: string }
export interface PoRow { poId: string; requestId: string; item: string; sentBy: string; comment: string; received: string }
export interface HistoryRow { id: string; item: string; requester: string; decision: string; tone: ChipTone; at: string; href: string }

export default function ApprovalsInbox({ tab, srRows, poRows, history }: { tab: "sr" | "po" | "history"; srRows: SrRow[]; poRows: PoRow[]; history: HistoryRow[] }) {
  const router = useRouter();
  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle={`${srRows.length} service request${srRows.length === 1 ? "" : "s"} and ${poRows.length} PO revision${poRows.length === 1 ? "" : "s"} are waiting for you.`}
        actions={<RefreshButton />}
      />
      <Tabs
        value={tab}
        onChange={(_, v) => router.push(v === "sr" ? "/hod/approvals" : `/hod/approvals?tab=${v}`)}
        aria-label="Approval type"
        sx={{ mb: 2, borderBottom: 1, borderColor: "divider" }}
      >
        <Tab value="sr" label={`Service requests (${srRows.length})`} />
        <Tab value="po" label={`PO revisions (${poRows.length})`} />
        <Tab value="history" label="Decided this month" />
      </Tabs>
      <SectionCard dense>
        <TableContainer>
          {tab === "sr" && (
            <Table aria-label="Service requests waiting for you">
              <TableHead>
                <TableRow>
                  <TableCell>Request</TableCell><TableCell>Requester</TableCell><TableCell align="right">Estimate</TableCell>
                  <TableCell>AI agent check</TableCell><TableCell>Round</TableCell><TableCell>Received</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {srRows.length === 0 && <EmptyRow cols={7} text="No service requests are waiting for you." />}
                {srRows.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell><Typography variant="h6" component="span" sx={{ display: "block" }}>{r.id}</Typography><Typography variant="body2" color="text.secondary">{r.item}</Typography></TableCell>
                    <TableCell><Typography variant="body2">{r.requester}</Typography><Typography variant="caption" color="text.secondary">{r.department}</Typography></TableCell>
                    <TableCell align="right">{r.estimate}</TableCell>
                    <TableCell><ToneChip label={r.ai.label} tone={r.ai.tone} /></TableCell>
                    <TableCell>{r.final ? <ToneChip label={r.round} tone="warning" /> : r.round}</TableCell>
                    <TableCell>{r.received}</TableCell>
                    <TableCell align="right"><Button component={Link} href={`/hod/requests/${r.id}`} variant="contained" size="small">Review</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {tab === "po" && (
            <Table aria-label="PO revisions waiting for you">
              <TableHead>
                <TableRow><TableCell>PO</TableCell><TableCell>Sent by</TableCell><TableCell>Comment</TableCell><TableCell>Received</TableCell><TableCell /></TableRow>
              </TableHead>
              <TableBody>
                {poRows.length === 0 && <EmptyRow cols={5} text="No PO revisions are waiting for you." />}
                {poRows.map((r) => (
                  <TableRow key={r.poId} hover>
                    <TableCell><Typography variant="h6" component="span" sx={{ display: "block" }}>{r.poId}</Typography><Typography variant="body2" color="text.secondary">{r.item} · {r.requestId}</Typography></TableCell>
                    <TableCell>{r.sentBy}</TableCell>
                    <TableCell sx={{ maxWidth: 360 }}><Typography variant="body2" noWrap title={r.comment}>{r.comment}</Typography></TableCell>
                    <TableCell>{r.received}</TableCell>
                    <TableCell align="right"><Button component={Link} href={`/hod/po/${r.poId}`} variant="contained" size="small">Revise</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {tab === "history" && (
            <Table aria-label="Decisions this month">
              <TableHead><TableRow><TableCell>Request</TableCell><TableCell>Requester</TableCell><TableCell>Decision</TableCell><TableCell>When</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {history.length === 0 && <EmptyRow cols={5} text="No decisions this month." />}
                {history.map((r, i) => (
                  <TableRow key={r.id + i} hover>
                    <TableCell><Typography variant="h6" component="span" sx={{ display: "block" }}>{r.id}</Typography><Typography variant="body2" color="text.secondary">{r.item}</Typography></TableCell>
                    <TableCell>{r.requester}</TableCell>
                    <TableCell><ToneChip label={r.decision} tone={r.tone} /></TableCell>
                    <TableCell>{r.at}</TableCell>
                    <TableCell align="right"><Button component={Link} href={r.href} size="small" endIcon={<Icon name="chevron_right" size={18} />}>Open</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TableContainer>
      </SectionCard>
      <Stack sx={{ mt: 2 }}>
        <InfoNote>A request you return goes back to the requester once. If you return it a second time it's cancelled.</InfoNote>
      </Stack>
    </>
  );
}

function EmptyRow({ cols, text }: { cols: number; text: string }) {
  return <TableRow><TableCell colSpan={cols}><Typography variant="body2" color="text.secondary">{text}</Typography></TableCell></TableRow>;
}
