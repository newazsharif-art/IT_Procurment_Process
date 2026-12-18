"use client";
import { Box, Button, Divider, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import Icon from "../Icon";
import { ActivityTimeline, InfoNote, KeyValueGrid, PageHeader, SectionCard, ToneChip, type ActivityData } from "../ui";
import type { PurchaseOrder, ServiceRequest } from "@/lib/types";
import type { PoBillTo } from "@/lib/pdf/PoDocument";
import { accountAssignmentLabel } from "@/lib/rules";
import { fmtDate, fmtDateTime, moneyPo } from "@/lib/format";

// The A4 preview is always shown as paper (light), whatever the theme.
const ink = "#1A1B20", muted = "#44474F", line = "#C4C6D0", brand = "#2459A8";

export default function PoPdfView({ po, sr, billTo, history, back }: { po: PurchaseOrder; sr: ServiceRequest; billTo: PoBillTo; history: ActivityData[]; back: { href: string; label: string } }) {
  const approved = po.status === "APPROVED";
  const cell = { color: ink, borderColor: line, fontSize: 13 };
  return (
    <>
      <PageHeader
        back={back}
        title={`${po.poId} · PDF`}
        chips={<ToneChip label={approved ? "PO approved" : `PO ${po.status.toLowerCase().replace("_", " ")}`} tone={approved ? "success" : "warning"} size="medium" />}
        actions={
          <Button component="a" href={`/api/po/${po.poId}/pdf`} variant="contained" startIcon={<Icon name="download" size={18} />}>
            Download PDF
          </Button>
        }
      />
      {!approved && <Box sx={{ mb: 2 }}><InfoNote tone="warning" icon="draft">Preview only: this PO isn't approved yet.</InfoNote></Box>}
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 320px", gap: 3, alignItems: "start" }}>
        <Paper elevation={3} sx={{ bgcolor: "#FFFFFF", color: ink, aspectRatio: "210 / 297", p: 5, borderRadius: 1, position: "relative", fontSize: 13 }} aria-label="Purchase order preview">
          <Stack direction="row" justifyContent="space-between" sx={{ borderBottom: `2px solid ${brand}`, pb: 2, mb: 3 }}>
            <Box>
              <Typography sx={{ fontSize: 28, color: brand }}>Purchase order</Typography>
              <Typography sx={{ color: muted, fontSize: 13 }}>PO type {po.poType} · Purchasing group {po.purchasingGroup}</Typography>
            </Box>
            <Box sx={{ textAlign: "right" }}>
              <Typography sx={{ fontWeight: 700, fontSize: 16 }}>{po.poId}</Typography>
              <Typography sx={{ color: muted, fontSize: 13 }}>Date {fmtDate(po.approvedAt || po.draftedAt)}</Typography>
            </Box>
          </Stack>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 2, mb: 3 }}>
            {[
              ["Supplier", [po.vendorName, `Vendor ${po.vendorId}`, po.vendorEmail]],
              ["Bill to", [billTo.companyName, `Company code ${billTo.companyCode}`, `Cost centre ${billTo.costCentre}`]],
              ["Deliver to", [po.deliveryAddress, `Needed by ${fmtDate(po.neededBy)}`]],
            ].map(([title, lines]) => (
              <Box key={title as string} sx={{ bgcolor: "#F3F3FA", borderRadius: 1, p: 1.5 }}>
                <Typography sx={{ fontSize: 11, color: muted, textTransform: "uppercase", letterSpacing: 0.5 }}>{title as string}</Typography>
                {(lines as string[]).map((l, i) => <Typography key={i} sx={{ fontSize: 13, fontWeight: i === 0 ? 700 : 400 }}>{l}</Typography>)}
              </Box>
            ))}
          </Box>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ bgcolor: "#D7E2FF" }}>
                {["#", "Item", "Qty", "Unit price", "Amount"].map((h, i) => <TableCell key={h} align={i >= 2 ? "right" : "left"} sx={{ ...cell, fontWeight: 700 }}>{h}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              <TableRow>
                <TableCell sx={cell}>1</TableCell>
                <TableCell sx={cell}><b>{po.materialCode}</b><br />{po.itemDetails}</TableCell>
                <TableCell sx={cell} align="right">{po.quantity}</TableCell>
                <TableCell sx={cell} align="right">{moneyPo(po.unitPrice)}</TableCell>
                <TableCell sx={cell} align="right">{moneyPo(po.subtotal)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <Box sx={{ ml: "auto", width: 260, mt: 1.5 }}>
            {[["Subtotal", po.subtotal], ["SST 8%", po.sst]].map(([k, v]) => (
              <Stack key={k as string} direction="row" justifyContent="space-between" sx={{ py: 0.5 }}><span>{k}</span><span>{moneyPo(v as number)}</span></Stack>
            ))}
            <Divider sx={{ borderColor: ink }} />
            <Stack direction="row" justifyContent="space-between" sx={{ py: 0.5, fontWeight: 700 }}><span>Total (MYR)</span><span>{moneyPo(po.total)}</span></Stack>
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2, mt: 3 }}>
            <Box sx={{ bgcolor: "#F3F3FA", borderRadius: 1, p: 1.5 }}>
              <Typography sx={{ fontSize: 11, color: muted, textTransform: "uppercase" }}>References</Typography>
              <Typography sx={{ fontSize: 13 }}>Service request {po.requestId}</Typography>
              <Typography sx={{ fontSize: 13 }}>Quotation {po.quotationRef}, valid until {fmtDate(po.quotationValidUntil)}</Typography>
              <Typography sx={{ fontSize: 13 }}>Account assignment: {accountAssignmentLabel(po.accountAssignment)}</Typography>
            </Box>
            <Box sx={{ bgcolor: "#F3F3FA", borderRadius: 1, p: 1.5 }}>
              <Typography sx={{ fontSize: 11, color: muted, textTransform: "uppercase" }}>Approved by</Typography>
              <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{po.approvedBy || "Not yet approved"}</Typography>
              <Typography sx={{ fontSize: 13 }}>IT Procurement</Typography>
              <Typography sx={{ fontSize: 13 }}>{po.approvedAt ? fmtDateTime(po.approvedAt) : ""}</Typography>
            </Box>
          </Box>
          <Typography sx={{ position: "absolute", bottom: 24, left: 40, right: 40, textAlign: "center", fontSize: 11, color: "#74777F", borderTop: `1px solid ${line}`, pt: 1 }}>
            Generated by the IT Procurement Request Portal demo. Not a real purchase order.
          </Typography>
        </Paper>
        <Stack gap={3} sx={{ position: "sticky", top: 88 }}>
          <SectionCard title="Summary" icon="summarize" dense>
            <KeyValueGrid columns={1} items={[
              { label: "Request", value: `${sr.requestId} · ${sr.hardwareType} × ${sr.quantity}` },
              { label: "Requested by", value: `${sr.requesterName} · ${sr.departmentName}` },
              { label: "Vendor", value: `${po.vendorName} · ${po.vendorId}` },
              { label: "Total", value: `${moneyPo(po.total)} incl. SST` },
            ]} />
          </SectionCard>
          <SectionCard title="History" icon="history" dense>
            <ActivityTimeline items={history} empty="No history yet." />
          </SectionCard>
        </Stack>
      </Box>
    </>
  );
}
