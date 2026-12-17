import { notFound, redirect } from "next/navigation";
import RfqTracker from "@/components/screens/RfqTracker";
import { requireRole } from "@/lib/session";
import { getRfqBundle, getSR } from "@/lib/repo";
import { opusMode } from "@/lib/opus/client";

export default async function RfqPage({ params }: { params: Promise<{ srId: string }> }) {
  await requireRole("itp");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr) notFound();
  if (sr.status === "SELECT_VENDORS" || sr.status === "RFQ_DRAFTING") redirect(`/itp/requests/${srId}/vendors`);
  const b = await getRfqBundle(srId);
  if (!b) notFound();
  return <RfqTracker sr={sr} rfq={b.rfq} vendors={b.vendors} simulated={opusMode() === "simulated"} />;
}
