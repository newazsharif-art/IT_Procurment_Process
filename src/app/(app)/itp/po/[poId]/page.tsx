import { notFound } from "next/navigation";
import PoReview from "@/components/screens/PoReview";
import { requireRole } from "@/lib/session";
import { getOpusTask, getPO, getSR, getVendors } from "@/lib/repo";
import { isPoReviewTask } from "@/lib/opus/tasks";

export default async function PoReviewPage({ params }: { params: Promise<{ poId: string }> }) {
  await requireRole("itp");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr) notFound();
  // Only whether Opus's first-review task is open goes to the screen, never the task or its callback (spec 07 5.2).
  const taskOpen = sr.status === "PO_FIRST_REVIEW" && isPoReviewTask(await getOpusTask(sr.requestId));
  return <PoReview po={po} sr={sr} vendors={(await getVendors()).filter((v) => v.registered)} taskOpen={taskOpen} />;
}
