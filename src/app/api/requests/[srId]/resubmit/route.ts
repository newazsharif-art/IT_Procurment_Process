import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { resubmit, type RequestInput } from "@/lib/workflow";

export async function POST(req: Request, { params }: { params: Promise<{ srId: string }> }) {
  const u = await apiUser("requester");
  if (!u) return unauthorized();
  const { srId } = await params;
  return handle(async () => resubmit(u, srId, await readJson<Partial<RequestInput>>(req)));
}
