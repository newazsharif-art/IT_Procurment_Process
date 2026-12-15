import { json, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { getRfqBundle } from "@/lib/repo";
import { fmtDate, moneyPo } from "@/lib/format";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * "Open the original quote file". The real files live in Opus (attachmentUrl); in this demo the
 * portal shows a simulated copy built from the stored quote option.
 */
export async function GET(req: Request, { params }: { params: Promise<{ optionId: string }> }) {
  const u = await apiUser("itp");
  if (!u) return unauthorized();
  const { optionId } = await params;
  const sr = new URL(req.url).searchParams.get("sr") ?? "";
  const b = await getRfqBundle(sr);
  const o = b?.options.find((x) => x.optionId === optionId);
  if (!b || !o) return json({ error: "Not found" }, 404);
  const v = b.vendors.find((x) => x.vendorId === o.vendorId);
  if (v?.attachmentUrl) return Response.redirect(v.attachmentUrl, 302);
  const rows: [string, string][] = [
    ["Vendor", `${o.vendorName} (${o.vendorId})`], ["Quotation", o.quotationRef], ["RFQ", `${b.rfq.rfqId} · ${b.rfq.emailSubject}`],
    ["Option", o.optionLabel || "—"], ["Model", o.model], ["Specification", o.specification], ["Unit price", `${moneyPo(o.unitPrice)} (${o.currency})`],
    ["Lead time", `${o.leadTimeDays} days`], ["Warranty", `${o.warrantyYears} year(s)`], ["Valid until", fmtDate(o.validUntil)], ["Stock", String(o.stock)],
  ];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(o.attachmentName)}</title>
<style>body{font-family:Roboto,system-ui,sans-serif;max-width:720px;margin:40px auto;color:#1A1B20;padding:0 16px}h1{color:#2459A8;font-weight:400}
table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #C4C6D0;padding:8px;vertical-align:top}td:first-child{color:#44474F;width:160px}
.note{background:#FFDEA6;padding:8px 12px;border-radius:8px;margin-bottom:16px}</style></head><body>
<div class="note">Simulated copy of the vendor's quotation file <b>${esc(o.attachmentName)}</b>. In production this opens the original attachment kept by Opus.</div>
<h1>Quotation ${esc(o.quotationRef)}</h1><table>${rows.map(([k, val]) => `<tr><td>${esc(k)}</td><td>${esc(val)}</td></tr>`).join("")}</table></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
