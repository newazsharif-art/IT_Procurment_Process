import "server-only";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import type { PurchaseOrder } from "../types";
import { PoDocument } from "./PoDocument";
import { getSR } from "../repo";

export async function renderPoPdf(po: PurchaseOrder): Promise<Buffer> {
  const sr = await getSR(po.requestId);
  return renderToBuffer(React.createElement(PoDocument, { po, sr }) as Parameters<typeof renderToBuffer>[0]);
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
