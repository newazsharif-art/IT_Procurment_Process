import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { hodPoRevision } from "@/lib/workflow";

export async function POST(req: Request, { params }: { params: Promise<{ poId: string }> }) {
  const u = await apiUser("hod");
  if (!u) return unauthorized();
  const { poId } = await params;
  return handle(async () => {
    const b = await readJson<{ deliveryAddress: string; neededBy: string; justification: string; comment?: string }>(req);
    return hodPoRevision(u, poId, { ...b, comment: b.comment ?? "" });
  });
}
