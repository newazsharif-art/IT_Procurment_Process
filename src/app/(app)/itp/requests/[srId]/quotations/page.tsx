import { notFound, redirect } from "next/navigation";
import Quotations from "@/components/screens/Quotations";
import { requireRole } from "@/lib/session";
import { getChoice, getPOForSR, getRfqBundle, getSR } from "@/lib/repo";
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
  return <Quotations sr={sr} rfq={b.rfq} options={b.options} choice={await getChoice(srId)} poId={po?.poId ?? null} simulated={opusMode() === "simulated"} />;
}
