import { json, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { getPO, getSR } from "@/lib/repo";
import { renderPoPdf } from "@/lib/pdf/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** P6 Download PDF: generated from stored PO data and streamed to the browser. */
export async function GET(req: Request, { params }: { params: Promise<{ poId: string }> }) {
  const u = await apiUser();
  if (!u) return unauthorized();
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr) return json({ error: "Not found" }, 404);
  const ok = u.role === "itp" || (po.status === "APPROVED" && ((u.role === "hod" && sr.hodEmail === u.email) || (u.role === "requester" && sr.requesterEmail === u.email)));
  if (!ok) return json({ error: "The PDF is available once the PO is approved" }, 403);
  const buf = await renderPoPdf(po);
  const inline = new URL(req.url).searchParams.get("inline") === "1";
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${po.poId}.pdf"`,
      "cache-control": "no-store",
    },
  });
}
