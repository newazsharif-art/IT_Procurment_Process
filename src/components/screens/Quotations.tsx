"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, LinearProgress, Radio, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TableSortLabel, TextField, Typography, useTheme,
} from "@mui/material";
import Icon from "../Icon";
import { InfoNote, LinkButton, PageHeader, SectionCard, SimulationBar, ToneChip, postJson } from "../ui";
import StatusChip from "../StatusChip";
import type { QuoteOption, Rfq, ServiceRequest, VendorChoice } from "@/lib/types";
import { CHOICE_REASONS, SCORING_WEIGHTS } from "@/lib/rules";
import { fmtDate, fmtDateTime, money, moneyPo } from "@/lib/format";

type Col = "vendorName" | "optionLabel" | "unitPrice" | "vsPlaceholderPercent" | "leadTimeDays" | "warrantyYears" | "validUntil" | "stock" | "score";
const COLS: { key: Col; label: string; align?: "right" }[] = [
  { key: "vendorName", label: "Vendor" },
  { key: "optionLabel", label: "Option" },
  { key: "unitPrice", label: "Unit price", align: "right" },
  { key: "vsPlaceholderPercent", label: "vs placeholder", align: "right" },
  { key: "leadTimeDays", label: "Lead time", align: "right" },
  { key: "warrantyYears", label: "Warranty", align: "right" },
  { key: "validUntil", label: "Valid until" },
  { key: "stock", label: "Stock", align: "right" },
  { key: "score", label: "Score", align: "right" },
];

export default function Quotations({ sr, rfq, options, choice, poId, simulated }: { sr: ServiceRequest; rfq: Rfq; options: QuoteOption[]; choice: VendorChoice | null; poId: string | null; simulated: boolean }) {
  const router = useRouter();
  const t = useTheme().palette.m3;
  const canChoose = sr.status === "SCORES_READY";
  // Default sort is by vendor name, not by score, so the screen doesn't steer the choice.
  const [sort, setSort] = useState<{ key: Col; dir: "asc" | "desc" }>({ key: "vendorName", dir: "asc" });
  const [picked, setPicked] = useState<string | null>(choice?.optionId ?? null);
  const [focus, setFocus] = useState<string | null>(choice?.optionId ?? options[0]?.optionId ?? null);
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const rows = useMemo(() => {
    const r = [...options];
    r.sort((a, b) => {
      const av = a[sort.key], bv = b[sort.key];
      const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return (sort.dir === "asc" ? c : -c) || a.optionNumber - b.optionNumber;
    });
    return r;
  }, [options, sort]);

  const vendorsReplied = new Set(options.map((o) => o.vendorId)).size;
  const sel = options.find((o) => o.optionId === (picked ?? focus)) ?? null;
  const pickedOpt = options.find((o) => o.optionId === picked) ?? null;
  const choose = (id: string) => { if (!canChoose) return; setPicked(id); setFocus(id); };

  async function confirm() {
    if (!picked) { setErr("Pick one quoted option"); return; }
    if (!reason) { setErr("A reason is required"); return; }
    if (reason === "Other" && !other.trim()) { setErr("Describe the reason"); return; }
    setBusy(true); setErr(null);
    const { ok, data } = await postJson(`/api/requests/${sr.requestId}/choice`, { optionId: picked, reason, reasonOther: other });
    setBusy(false);
    if (!ok) { setErr(data.error ?? "Something went wrong"); return; }
    router.refresh();
  }

  return (
    <>
      <PageHeader
        back={{ href: "/itp/quotations", label: "Quotations" }}
        title={`Quotations · ${sr.requestId} · ${sr.hardwareType} × ${sr.quantity}`}
        chips={<StatusChip status={sr.status} role="itp" size="medium" />}
        subtitle={`Placeholder ${money(sr.placeholderUnitPrice)} each · needed by ${fmtDate(sr.neededBy)} · ${vendorsReplied} vendor${vendorsReplied === 1 ? "" : "s"} replied · ${options.length} option${options.length === 1 ? "" : "s"}${rfq.scoredAt ? ` · scored ${fmtDateTime(rfq.scoredAt)}` : ""}`}
        actions={poId ? <LinkButton href={`/itp/po/${poId}`} icon="receipt_long">Open PO</LinkButton> : undefined}
      />
      {simulated && sr.status === "PO_DRAFTING" && (
        <SimulationBar srId={sr.requestId} actions={[{ action: "advance", label: "Run AI PO drafting", icon: "auto_awesome" }]} />
      )}
      {sr.status === "PO_DRAFTING" && !simulated && <Box sx={{ mb: 2 }}><InfoNote tone="tertiary" icon="auto_awesome">The AI agent is drafting the PO.</InfoNote></Box>}
      <Box sx={{ mb: 2 }}>
        <InfoNote tone="tertiary" icon="auto_awesome">
          Scored by the AI agent as a weighted match against the agreed criteria. <strong>The score is not a recommendation; you choose the vendor.</strong>{" "}
          Weights: {SCORING_WEIGHTS.map((w) => `${w.label} ${w.weight}`).join(" · ")}.
        </InfoNote>
      </Box>
      <SectionCard dense>
        <TableContainer>
          <Table size="small" aria-label="Quoted options">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">Pick</TableCell>
                {COLS.map((c) => (
                  <TableCell key={c.key} align={c.align} sortDirection={sort.key === c.key ? sort.dir : false}>
                    <TableSortLabel active={sort.key === c.key} direction={sort.key === c.key ? sort.dir : "asc"}
                      onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === "asc" ? "desc" : "asc" }))}>
                      {c.label}
                    </TableSortLabel>
                  </TableCell>
                ))}
                <TableCell>Flags</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={11}>No scored options yet.</TableCell></TableRow>}
              {rows.map((o) => {
                const isPicked = picked === o.optionId;
                return (
                  <TableRow key={o.optionId} hover selected={isPicked} onClick={() => { setFocus(o.optionId); choose(o.optionId); }}
                    sx={{ cursor: "pointer", "&.Mui-selected, &.Mui-selected:hover": { bgcolor: t.primaryContainer } }}>
                    <TableCell padding="checkbox">
                      <Radio checked={isPicked} disabled={!canChoose && !isPicked} onChange={() => choose(o.optionId)} onClick={(e) => e.stopPropagation()}
                        slotProps={{ input: { "aria-label": `Pick ${o.vendorName} ${o.optionLabel || o.model}` } }} />
                    </TableCell>
                    <TableCell><Typography variant="body2" sx={{ fontWeight: 500 }}>{o.vendorName}</Typography></TableCell>
                    <TableCell><Typography variant="body2">{o.optionLabel ? `${o.optionLabel} · ` : ""}{o.model}</Typography></TableCell>
                    <TableCell align="right">{moneyPo(o.unitPrice)}</TableCell>
                    <TableCell align="right">{o.vsPlaceholderPercent > 0 ? "+" : ""}{o.vsPlaceholderPercent}%</TableCell>
                    <TableCell align="right">{o.leadTimeDays} days</TableCell>
                    <TableCell align="right">{o.warrantyYears} yr</TableCell>
                    <TableCell>{fmtDate(o.validUntil)}</TableCell>
                    <TableCell align="right">{o.stock}</TableCell>
                    <TableCell align="right"><Typography variant="body2" sx={{ fontWeight: 700 }}>{o.score}%</Typography></TableCell>
                    <TableCell>
                      <Stack gap={0.5} alignItems="flex-start">
                        {o.flags ? o.flags.split(",").map((f) => f.trim()).filter(Boolean).map((f) => <ToneChip key={f} label={f} tone="warning" icon="flag" />) : <Typography variant="caption" color="text.secondary">None</Typography>}
                      </Stack>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </SectionCard>

      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 3, mt: 3, alignItems: "start" }}>
        <SectionCard title={sel ? `Score breakdown · ${sel.vendorName}${sel.optionLabel ? " · " + sel.optionLabel : ""}` : "Score breakdown"} icon="analytics" tone="tertiary" id="breakdown-h">
          {!sel ? <Typography variant="body2">Select a row to see its breakdown.</Typography> : (
            <Stack gap={1.25}>
              <Typography variant="body2">{sel.model} · {sel.specification}</Typography>
              {SCORING_WEIGHTS.map((w) => {
                const v = sel[w.key];
                return (
                  <Box key={w.key}>
                    <Stack direction="row" justifyContent="space-between"><Typography variant="body2">{w.label} <Typography component="span" variant="caption">(weight {w.weight})</Typography></Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{v} / 100</Typography></Stack>
                    <LinearProgress variant="determinate" value={v} aria-label={`${w.label} ${v} out of 100`} sx={{ height: 6, borderRadius: 3, bgcolor: "rgba(127,127,127,.25)", "& .MuiLinearProgress-bar": { bgcolor: t.onTertiaryContainer } }} />
                  </Box>
                );
              })}
              <Stack direction="row" justifyContent="space-between" sx={{ pt: 1 }}><Typography variant="h6">Weighted score</Typography><Typography variant="h6">{sel.score}%</Typography></Stack>
              <Button component="a" href={`/api/quotes/${encodeURIComponent(sel.optionId)}?sr=${sr.requestId}`} target="_blank" rel="noopener" variant="text" startIcon={<Icon name="open_in_new" size={18} />} sx={{ alignSelf: "flex-start", color: "inherit" }}>
                Open quote file {sel.attachmentName}
              </Button>
            </Stack>
          )}
        </SectionCard>

        <SectionCard title="Your choice" icon="how_to_vote" id="choice-h">
          {!canChoose && choice && pickedOpt ? (
            <Stack gap={1}>
              <Typography variant="body1" sx={{ fontWeight: 500 }}>{pickedOpt.vendorName} · {pickedOpt.optionLabel || pickedOpt.model}</Typography>
              <Typography variant="body2">{sr.quantity} × {moneyPo(pickedOpt.unitPrice)} = {moneyPo(sr.quantity * pickedOpt.unitPrice)}</Typography>
              <Typography variant="body2" color="text.secondary">Reason: {choice.reason === "Other" ? choice.reasonOther : choice.reason} · chosen by {choice.chosenBy}, {fmtDateTime(choice.chosenAt)}</Typography>
            </Stack>
          ) : !canChoose ? (
            <Typography variant="body2" color="text.secondary">Not waiting for a vendor choice.</Typography>
          ) : (
            <Stack gap={2}>
              {pickedOpt ? (
                <Box>
                  <Typography variant="body1" sx={{ fontWeight: 500 }}>{pickedOpt.vendorName} · {pickedOpt.optionLabel || pickedOpt.model}</Typography>
                  <Typography variant="body2">{sr.quantity} × {moneyPo(pickedOpt.unitPrice)} = <strong>{moneyPo(sr.quantity * pickedOpt.unitPrice)}</strong> (excl. SST)</Typography>
                </Box>
              ) : <Typography variant="body2" color="text.secondary">Pick an option in the table.</Typography>}
              <Box role="radiogroup" aria-label="Reason for your choice (required)">
                <Typography variant="caption" color="text.secondary">Reason (required)</Typography>
                <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 0.5 }}>
                  {CHOICE_REASONS.map((r) => (
                    <Chip key={r} label={r} role="radio" aria-checked={reason === r} clickable onClick={() => setReason(r)}
                      color={reason === r ? "primary" : "default"} variant={reason === r ? "filled" : "outlined"}
                      icon={reason === r ? <Icon name="check" size={16} /> : undefined} />
                  ))}
                </Stack>
              </Box>
              {reason === "Other" && <TextField label="Describe the reason" required value={other} onChange={(e) => setOther(e.target.value)} />}
              {err && <Alert severity="error">{err}</Alert>}
              <InfoNote icon="auto_awesome" tone="tertiary">The AI agent drafts the PO next.</InfoNote>
              <Button variant="contained" onClick={confirm} disabled={busy || !picked} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Icon name="check" size={18} />}>
                Confirm vendor
              </Button>
            </Stack>
          )}
        </SectionCard>
      </Box>
    </>
  );
}
