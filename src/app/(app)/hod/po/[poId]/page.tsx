import { notFound } from "next/navigation";
import HodPoRevision from "@/components/screens/HodPoRevision";
import { requireRole } from "@/lib/session";
import { getOpusTask, getPO, getSR } from "@/lib/repo";
import { isPoRevisionTask } from "@/lib/opus/tasks";
import { addDaysYmd, todayMyt } from "@/lib/format";

export default async function HodPoPage({ params }: { params: Promise<{ poId: string }> }) {
  const user = await requireRole("hod");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr || sr.hodEmail !== user.email) notFound();
  // Only whether Opus's PO revision task is open goes to the screen, never the task or its callback (spec 08 5.2).
  const taskOpen = sr.status === "PO_WITH_HOD" && isPoRevisionTask(await getOpusTask(sr.requestId));
  return <HodPoRevision po={po} sr={sr} minDate={addDaysYmd(todayMyt(), 1)} taskOpen={taskOpen} />;
}
