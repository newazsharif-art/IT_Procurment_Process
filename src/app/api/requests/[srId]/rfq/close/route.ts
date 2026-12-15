import { handle, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { closeRfq } from "@/lib/workflow";

export async function POST(_req: Request, { params }: { params: Promise<{ srId: string }> }) {
  const u = await apiUser("itp");
  if (!u) return unauthorized();
  const { srId } = await params;
  return handle(async () => closeRfq(u, srId));
}
