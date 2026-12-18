import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { PurchaseOrder } from "../types";
import { fmtDate, fmtDateTime, moneyPo } from "../format";
import { accountAssignmentLabel } from "../rules";

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 9.5, fontFamily: "Helvetica", color: "#1A1B20" },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: "#2459A8", paddingBottom: 12, marginBottom: 16 },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", color: "#2459A8" },
  muted: { color: "#44474F" },
  label: { color: "#44474F", fontSize: 8, marginBottom: 2, textTransform: "uppercase" },
  bold: { fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", gap: 16, marginBottom: 14 },
  box: { flex: 1, padding: 10, backgroundColor: "#F3F3FA", borderRadius: 4 },
  th: { flexDirection: "row", backgroundColor: "#D7E2FF", padding: 6, fontFamily: "Helvetica-Bold" },
  td: { flexDirection: "row", padding: 6, borderBottomWidth: 1, borderBottomColor: "#C4C6D0" },
  totals: { marginLeft: "auto", width: 220, marginTop: 8 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  footer: { position: "absolute", bottom: 28, left: 40, right: 40, textAlign: "center", fontSize: 8, color: "#74777F", borderTopWidth: 1, borderTopColor: "#C4C6D0", paddingTop: 8 },
});

/** "Bill to" values from the portal's records (poBillTo in store.ts), not from the drafted PO. */
export interface PoBillTo { companyName: string; companyCode: string; costCentre: string }

export function PoDocument({ po, billTo }: { po: PurchaseOrder; billTo: PoBillTo }) {
  return (
    <Document title={`${po.poId} purchase order`} author="IT Procurement Request Portal (demo)">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.title}>Purchase order</Text>
            <Text style={s.muted}>PO type {po.poType} · Purchasing group {po.purchasingGroup}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[s.bold, { fontSize: 12 }]}>{po.poId}</Text>
            <Text style={s.muted}>Date {fmtDate(po.approvedAt || po.draftedAt)}</Text>
          </View>
        </View>

        <View style={s.row}>
          <View style={s.box}>
            <Text style={s.label}>Supplier</Text>
            <Text style={s.bold}>{po.vendorName}</Text>
            <Text>Vendor {po.vendorId}</Text>
            <Text>{po.vendorEmail}</Text>
          </View>
          <View style={s.box}>
            <Text style={s.label}>Bill to</Text>
            <Text style={s.bold}>{billTo.companyName}</Text>
            <Text>Company code {billTo.companyCode}</Text>
            <Text>Cost centre {billTo.costCentre}</Text>
          </View>
          <View style={s.box}>
            <Text style={s.label}>Deliver to</Text>
            <Text>{po.deliveryAddress}</Text>
            <Text>Needed by {fmtDate(po.neededBy)}</Text>
          </View>
        </View>

        <View style={s.th}>
          <Text style={{ width: 24 }}>#</Text>
          <Text style={{ flex: 1 }}>Item</Text>
          <Text style={{ width: 40, textAlign: "right" }}>Qty</Text>
          <Text style={{ width: 80, textAlign: "right" }}>Unit price</Text>
          <Text style={{ width: 90, textAlign: "right" }}>Amount</Text>
        </View>
        <View style={s.td}>
          <Text style={{ width: 24 }}>1</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.bold}>{po.materialCode}</Text>
            <Text>{po.itemDetails}</Text>
          </View>
          <Text style={{ width: 40, textAlign: "right" }}>{po.quantity}</Text>
          <Text style={{ width: 80, textAlign: "right" }}>{moneyPo(po.unitPrice)}</Text>
          <Text style={{ width: 90, textAlign: "right" }}>{moneyPo(po.subtotal)}</Text>
        </View>

        <View style={s.totals}>
          <View style={s.totalRow}><Text>Subtotal</Text><Text>{moneyPo(po.subtotal)}</Text></View>
          <View style={s.totalRow}><Text>SST 8%</Text><Text>{moneyPo(po.sst)}</Text></View>
          <View style={[s.totalRow, { borderTopWidth: 1, borderTopColor: "#1A1B20", marginTop: 2 }]}>
            <Text style={s.bold}>Total (MYR)</Text><Text style={s.bold}>{moneyPo(po.total)}</Text>
          </View>
        </View>

        <View style={[s.row, { marginTop: 20 }]}>
          <View style={s.box}>
            <Text style={s.label}>References</Text>
            <Text>Service request {po.requestId}</Text>
            <Text>Quotation {po.quotationRef}, valid until {fmtDate(po.quotationValidUntil)}</Text>
            <Text>Account assignment: {accountAssignmentLabel(po.accountAssignment)}</Text>
          </View>
          <View style={s.box}>
            <Text style={s.label}>Approved by</Text>
            <Text style={s.bold}>{po.approvedBy || "Not yet approved"}</Text>
            <Text>IT Procurement</Text>
            <Text>{po.approvedAt ? fmtDateTime(po.approvedAt) : ""}</Text>
          </View>
        </View>

        <Text style={s.footer} fixed>
          Generated by the IT Procurement Request Portal demo. Not a real purchase order.
        </Text>
      </Page>
    </Document>
  );
}
