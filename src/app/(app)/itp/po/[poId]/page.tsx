import { notFound } from "next/navigation";
import PoReview from "@/components/screens/PoReview";
import { requireRole } from "@/lib/session";
import { getOpusTask, getPO, getSR, getVendors } from "@/lib/repo";
import { isPoReviewTask, isPoSecondReviewTask } from "@/lib/opus/tasks";
import { poBillTo } from "@/lib/pdf/store";

export default async function PoReviewPage({ params }: { params: Promise<{ poId: string }> }) {
  await requireRole("itp");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr) notFound();
  // Only whether Opus's review task is open goes to the screen, never the task or its callback (spec 07 5.2, spec 09 5.2).
  const task = await getOpusTask(sr.requestId);
  const taskOpen = (sr.status === "PO_FIRST_REVIEW" && isPoReviewTask(task)) || (sr.status === "PO_SECOND_REVIEW" && isPoSecondReviewTask(task));
  // Company code and cost centre shown from the portal's records, as on the PDF (they are read-only on P5).
  const codes = await poBillTo(po);
  return <PoReview po={{ ...po, companyCode: codes.companyCode, costCentre: codes.costCentre }} sr={sr} vendors={(await getVendors()).filter((v) => v.registered)} taskOpen={taskOpen} />;
}
