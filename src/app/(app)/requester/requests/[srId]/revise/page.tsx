import { notFound, redirect } from "next/navigation";
import ReviseForm from "@/components/screens/ReviseForm";
import { requireRole } from "@/lib/session";
import { getHardware, getOpusTask, getSR } from "@/lib/repo";
import { addDaysYmd, todayMyt } from "@/lib/format";

export default async function RevisePage({ params }: { params: Promise<{ srId: string }> }) {
  const user = await requireRole("requester");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr || sr.requesterEmail !== user.email) notFound();
  if (sr.status !== "RETURNED") redirect(`/requester/requests/${srId}`);
  // Only whether the task is open goes to the browser, never the task record (it holds the callback token).
  const taskOpen = (await getOpusTask(srId))?.taskType === "REQUESTER_REVISION";
  return <ReviseForm sr={sr} hardware={await getHardware()} minDate={addDaysYmd(todayMyt(), 1)} taskOpen={taskOpen} />;
}
