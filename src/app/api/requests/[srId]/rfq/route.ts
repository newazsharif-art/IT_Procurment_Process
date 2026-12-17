import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { sendRfq } from "@/lib/workflow";

export async function POST(req: Request, { params }: { params: Promise<{ srId: string }> }) {
  const u = await apiUser("itp");
  if (!u) return unauthorized();
  const { srId } = await params;
  return handle(async () => {
    const b = await readJson<{ vendorIds: string[]; quoteDeadline: string; emailDraft: string }>(req);
    return sendRfq(u, srId, Array.isArray(b.vendorIds) ? b.vendorIds : [], b.quoteDeadline, b.emailDraft);
  });
}
