import { notFound, redirect } from "next/navigation";
import PoPdfView from "@/components/screens/PoPdfView";
import { requireRole } from "@/lib/session";
import { getActivity, getPO, getSR } from "@/lib/repo";
import { poBillTo } from "@/lib/pdf/store";

/** P6 · reachable by IT Procurement, and by the requester and HOD once the PO is approved. */
export default async function PoPdfPage({ params }: { params: Promise<{ poId: string }> }) {
  const user = await requireRole("itp", "hod", "requester");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr) notFound();
  if (user.role === "requester" && (sr.requesterEmail !== user.email || po.status !== "APPROVED")) redirect("/requester/requests");
  if (user.role === "hod" && (sr.hodEmail !== user.email || po.status !== "APPROVED")) redirect("/hod");
  const history = (await getActivity(sr.requestId))
    .filter((a) => /PO approved|PO drafted|Vendor chosen|PO revised|PO sent to/.test(a.action))
    .map((a) => ({ at: a.at, actorName: a.actorName, actorType: a.actorType, action: a.action, comment: a.comment }));
  const back = user.role === "itp" ? { href: `/itp/po/${poId}`, label: poId } : user.role === "hod" ? { href: `/hod/po/${poId}`, label: poId } : { href: `/requester/requests/${sr.requestId}`, label: sr.requestId };
  return <PoPdfView po={po} sr={sr} billTo={await poBillTo(po)} history={history} back={back} />;
}
