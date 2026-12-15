import { notFound } from "next/navigation";
import HodReview from "@/components/screens/HodReview";
import { requireRole } from "@/lib/session";
import { getActivity, getOpusTask, getSR } from "@/lib/repo";
import { visibleActivity } from "@/lib/views";
import { isHodTaskFor } from "@/lib/opus/tasks";

export default async function HodReviewPage({ params }: { params: Promise<{ srId: string }> }) {
  const user = await requireRole("hod");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr || sr.hodEmail !== user.email || sr.status === "DRAFT") notFound();
  // Only whether the task is open goes to the browser, never the task record (it holds the callback token).
  const taskOpen = sr.status === "WITH_HOD" && isHodTaskFor(await getOpusTask(srId), sr);
  return <HodReview sr={sr} activity={visibleActivity(await getActivity(srId), "hod")} taskOpen={taskOpen} />;
}
