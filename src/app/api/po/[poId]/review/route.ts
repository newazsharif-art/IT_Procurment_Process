import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { poReview } from "@/lib/workflow";
import type { PurchaseOrder } from "@/lib/types";

export async function POST(req: Request, { params }: { params: Promise<{ poId: string }> }) {
  const u = await apiUser("itp");
  if (!u) return unauthorized();
  const { poId } = await params;
  return handle(async () => {
    const b = await readJson<{ decision: "APPROVE" | "SEND_TO_HOD" | "CANCEL"; comment?: string; fields?: Partial<PurchaseOrder> }>(req);
    return poReview(u, poId, b.decision, b.comment ?? "", b.fields ?? {});
  });
}
