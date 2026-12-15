import { notFound, redirect } from "next/navigation";
import RequestDetailView from "@/components/screens/RequestDetailView";
import { requireRole } from "@/lib/session";
import { getActivity, getPOForSR, getSR } from "@/lib/repo";
import { visibleActivity } from "@/lib/views";
import { opusMode } from "@/lib/opus/client";

export default async function RequestDetailPage({ params, searchParams }: { params: Promise<{ srId: string }>; searchParams: Promise<{ submitted?: string }> }) {
  const user = await requireRole("requester");
  const { srId } = await params;
  const { submitted } = await searchParams;
  const sr = await getSR(srId);
  if (!sr || sr.requesterEmail !== user.email) notFound();
  if (sr.status === "DRAFT") redirect(`/requester/new?draft=${srId}`);
  // The requester never sees quotation prices or scores: only the SR, its activity and, once approved, the PO PDF link.
  const activity = visibleActivity(await getActivity(srId), "requester");
  const po = sr.status === "COMPLETED" ? await getPOForSR(srId) : null;
  return <RequestDetailView sr={sr} activity={activity} poId={po?.status === "APPROVED" ? po.poId : null} simulated={opusMode() === "simulated"} justSubmitted={!!submitted} />;
}
