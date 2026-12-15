import { handle, json, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { getPO, getSR } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ poId: string }> }) {
  const u = await apiUser();
  if (!u) return unauthorized();
  const { poId } = await params;
  return handle(async () => {
    const po = await getPO(poId);
    const sr = po ? await getSR(po.requestId) : null;
    const allowed = po && sr && (u.role === "itp" || (u.role === "hod" && sr.hodEmail === u.email) || (u.role === "requester" && sr.requesterEmail === u.email && po.status === "APPROVED"));
    if (!allowed) return json({ error: "Not found" }, 404);
    return { po };
  });
}
