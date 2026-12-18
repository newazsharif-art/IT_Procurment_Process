import { notFound } from "next/navigation";
import PoReview from "@/components/screens/PoReview";
import { requireRole } from "@/lib/session";
import { getOpusTask, getPO, getSR, getVendors } from "@/lib/repo";
import { isPoReviewTask, isPoSecondReviewTask } from "@/lib/opus/tasks";

export default async function PoReviewPage({ params }: { params: Promise<{ poId: string }> }) {
  await requireRole("itp");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr) notFound();
  // Only whether Opus's review task is open goes to the screen, never the task or its callback (spec 07 5.2, spec 09 5.2).
  const task = await getOpusTask(sr.requestId);
  const taskOpen = (sr.status === "PO_FIRST_REVIEW" && isPoReviewTask(task)) || (sr.status === "PO_SECOND_REVIEW" && isPoSecondReviewTask(task));
  return <PoReview po={po} sr={sr} vendors={(await getVendors()).filter((v) => v.registered)} taskOpen={taskOpen} />;
}
