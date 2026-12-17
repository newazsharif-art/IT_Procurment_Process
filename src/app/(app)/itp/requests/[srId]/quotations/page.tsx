import { notFound, redirect } from "next/navigation";
import Quotations from "@/components/screens/Quotations";
import { requireRole } from "@/lib/session";
import { getChoice, getOpusTask, getPOForSR, getRfqBundle, getSR } from "@/lib/repo";
import { isChoiceTask } from "@/lib/opus/tasks";
import { opusMode } from "@/lib/opus/client";

export default async function QuotationsPage({ params }: { params: Promise<{ srId: string }> }) {
  await requireRole("itp");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr) notFound();
  const b = await getRfqBundle(srId);
  if (!b) redirect(sr.status === "SELECT_VENDORS" || sr.status === "RFQ_DRAFTING" ? `/itp/requests/${srId}/vendors` : "/itp/queue");
  if (["WAITING_FOR_QUOTES", "SCORING"].includes(sr.status)) redirect(`/itp/requests/${srId}/rfq`);
  const po = await getPOForSR(srId);
  // Only whether Opus's vendor-choice task is open goes to the screen, never the task or its callback (spec 06 5.2).
  const taskOpen = sr.status === "SCORES_READY" && isChoiceTask(await getOpusTask(srId));
  return <Quotations sr={sr} rfq={b.rfq} options={b.options} choice={await getChoice(srId)} poId={po?.poId ?? null} taskOpen={taskOpen} simulated={opusMode() === "simulated"} />;
}
