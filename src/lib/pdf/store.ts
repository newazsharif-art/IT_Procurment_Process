import "server-only";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import type { PurchaseOrder } from "../types";
import { PoDocument, type PoBillTo } from "./PoDocument";
import { getCompanies, getSR } from "../repo";

/**
 * The "Bill to" block of the PO (PDF and P6 preview), from the portal's own records, not from the
 * AI-drafted PO: company name and cost centre from the request, company code from the company table.
 * Falls back to the PO's values only when the request or company is missing.
 */
export async function poBillTo(po: PurchaseOrder): Promise<PoBillTo> {
  const sr = await getSR(po.requestId);
  const company = sr ? (await getCompanies()).find((c) => c.companyName === sr.companyName) : undefined;
  return {
    companyName: sr?.companyName || "Gamuda Berhad",
    companyCode: company?.companyCode || po.companyCode,
    costCentre: sr?.costCentre || po.costCentre,
  };
}

export async function renderPoPdf(po: PurchaseOrder): Promise<Buffer> {
  const billTo = await poBillTo(po);
  return renderToBuffer(React.createElement(PoDocument, { po, billTo }) as Parameters<typeof renderToBuffer>[0]);
}

/** Store a copy in Vercel Blob when BLOB_READ_WRITE_TOKEN is set; otherwise PDFs are streamed on demand. */
export async function storePoPdf(po: PurchaseOrder): Promise<string> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return "";
  const { put } = await import("@vercel/blob");
  const buf = await renderPoPdf(po);
  const res = await put(`ipp/po/${po.poId}.pdf`, buf, {
    access: "public",
    contentType: "application/pdf",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  return res.url;
}
