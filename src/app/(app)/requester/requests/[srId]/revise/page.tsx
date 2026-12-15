import { notFound, redirect } from "next/navigation";
import ReviseForm from "@/components/screens/ReviseForm";
import { requireRole } from "@/lib/session";
import { getHardware, getSR } from "@/lib/repo";
import { addDaysYmd, todayMyt } from "@/lib/format";

export default async function RevisePage({ params }: { params: Promise<{ srId: string }> }) {
  const user = await requireRole("requester");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr || sr.requesterEmail !== user.email) notFound();
  if (sr.status !== "RETURNED") redirect(`/requester/requests/${srId}`);
  return <ReviseForm sr={sr} hardware={await getHardware()} minDate={addDaysYmd(todayMyt(), 1)} />;
}
