"use client";
import Link from "next/link";
import { Alert, Button, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import Icon from "../Icon";
import { LinkButton, PageHeader, RefreshButton, SectionCard } from "../ui";
import StatusChip from "../StatusChip";
import type { SrStatus } from "@/lib/types";

export interface MyRow { id: string; item: string; qty: number; submitted: string; status: SrStatus; round: number; nextStep: string; href: string }

export default function MyRequests({ rows, filters, current, banner }: {
  rows: MyRow[];
  filters: { key: string; label: string; count: number }[];
  current: string;
  banner: { id: string; hod: string; href: string } | null;
}) {
  return (
    <>
      <PageHeader title="My requests" actions={<><RefreshButton /><LinkButton href="/requester/new" icon="add">New request</LinkButton></>} />
      {banner && (
        <Alert
          severity="warning"
          icon={<Icon name="undo" />}
          sx={{ mb: 2, alignItems: "center" }}
          action={<Button component={Link} href={banner.href} variant="contained" size="small">Revise request</Button>}
        >
          {banner.id} was returned by {banner.hod}. Revise and resubmit it. This is the last round.
        </Alert>
      )}
      <Stack direction="row" gap={1} sx={{ mb: 2 }} flexWrap="wrap" role="navigation" aria-label="Filter requests">
        {filters.map((f) => (
          <Chip
            key={f.key}
            component={Link}
            href={f.key === "all" ? "/requester/requests" : `/requester/requests?filter=${f.key}`}
            clickable
            label={`${f.label} · ${f.count}`}
            color={current === f.key ? "primary" : "default"}
            variant={current === f.key ? "filled" : "outlined"}
            aria-current={current === f.key ? "true" : undefined}
            icon={current === f.key ? <Icon name="check" size={16} /> : undefined}
          />
        ))}
      </Stack>
      <SectionCard dense>
        <TableContainer>
          <Table size="medium" aria-label="My requests">
            <TableHead>
              <TableRow>
                <TableCell>Request</TableCell>
                <TableCell align="right">Qty</TableCell>
                <TableCell>Submitted</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Next step</TableCell>
                <TableCell align="right"><span className="sr-only">Open</span></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={6}><Typography variant="body2" color="text.secondary">No requests match this filter.</Typography></TableCell></TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={r.id} hover>
                  <TableCell>
                    <Typography variant="h6" component="span" sx={{ display: "block" }}>{r.id}</Typography>
                    <Typography variant="body2" color="text.secondary">{r.item}</Typography>
                  </TableCell>
                  <TableCell align="right">{r.qty}</TableCell>
                  <TableCell>{r.submitted}</TableCell>
                  <TableCell><StatusChip status={r.status} role="requester" round={r.round} /></TableCell>
                  <TableCell><Typography variant="body2">{r.nextStep}</Typography></TableCell>
                  <TableCell align="right">
                    <Button component={Link} href={r.href} size="small" endIcon={<Icon name="chevron_right" size={18} />} aria-label={`Open ${r.id}`}>Open</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </SectionCard>
    </>
  );
}
