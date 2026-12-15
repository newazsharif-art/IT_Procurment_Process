import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { hodDecision } from "@/lib/workflow";

export async function POST(req: Request, { params }: { params: Promise<{ srId: string }> }) {
  const u = await apiUser("hod");
  if (!u) return unauthorized();
  const { srId } = await params;
  return handle(async () => {
    const b = await readJson<{ decision: "APPROVE" | "RETURN"; comment?: string }>(req);
    return hodDecision(u, srId, b.decision, b.comment ?? "");
  });
}
