import { notFound } from "next/navigation";
import HodPoRevision from "@/components/screens/HodPoRevision";
import { requireRole } from "@/lib/session";
import { getPO, getSR } from "@/lib/repo";
import { addDaysYmd, todayMyt } from "@/lib/format";

export default async function HodPoPage({ params }: { params: Promise<{ poId: string }> }) {
  const user = await requireRole("hod");
  const { poId } = await params;
  const po = await getPO(poId);
  const sr = po ? await getSR(po.requestId) : null;
  if (!po || !sr || sr.hodEmail !== user.email) notFound();
  return <HodPoRevision po={po} sr={sr} minDate={addDaysYmd(todayMyt(), 1)} />;
}
