import { notFound } from "next/navigation";
import PoReview from "@/components/screens/PoReview";
import { requireRole } from "@/lib/session";
import { getPO, getSR, getVendors } from "@/lib/repo";

export default async function PoReviewPage({ params }: { params: Promise<{ poId: string }> }) {
  await requireRole("itp");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr) notFound();
  return <PoReview po={po} sr={sr} vendors={(await getVendors()).filter((v) => v.registered)} />;
}
