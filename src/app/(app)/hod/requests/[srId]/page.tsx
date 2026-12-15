import { notFound } from "next/navigation";
import HodReview from "@/components/screens/HodReview";
import { requireRole } from "@/lib/session";
import { getActivity, getSR } from "@/lib/repo";
import { visibleActivity } from "@/lib/views";

export default async function HodReviewPage({ params }: { params: Promise<{ srId: string }> }) {
  const user = await requireRole("hod");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr || sr.hodEmail !== user.email || sr.status === "DRAFT") notFound();
  return <HodReview sr={sr} activity={visibleActivity(await getActivity(srId), "hod")} />;
}
