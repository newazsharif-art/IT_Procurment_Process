import { notFound, redirect } from "next/navigation";
import SelectVendors from "@/components/screens/SelectVendors";
import { requireRole } from "@/lib/session";
import { getOpusTask, getSR, listAllRfqVendors, listSRs } from "@/lib/repo";
import { defaultDeadline, vendorsForRequest } from "@/lib/workflow";
import { fmtDate, toMytIso } from "@/lib/format";
import { isVendorTask, opusEmailDraft } from "@/lib/opus/tasks";
import { opusMode } from "@/lib/opus/client";
import { rfqEmailHtml, sanitizeEmailHtml } from "@/lib/html";

function fmtDuration(ms: number) {
  const h = ms / 3600_000;
  if (h < 24) return `${Math.max(1, Math.round(h))} h`;
  const d = Math.round((h / 24) * 10) / 10;
  return `${d} day${d === 1 ? "" : "s"}`;
}

export default async function SelectVendorsPage({ params }: { params: Promise<{ srId: string }> }) {
  await requireRole("itp");
  const { srId } = await params;
  const sr = await getSR(srId);
  if (!sr) notFound();
  if (sr.status !== "SELECT_VENDORS" && sr.status !== "RFQ_DRAFTING") redirect(`/itp/requests/${srId}/rfq`);
  // Spec 05: the email draft comes from the open vendor-selection task. Only the sanitised draft
  // reaches the browser, never the task record (it holds the callback token).
  const task = await getOpusTask(srId);
  const taskOpen = sr.status === "SELECT_VENDORS" && isVendorTask(task);
  const opusDraftHtml = taskOpen ? sanitizeEmailHtml(opusEmailDraft(task!)) : "";
  const { category, vendors } = await vendorsForRequest(sr);
  // "Average reply" and "Last quote" come from RFQ history stored in the portal.
  const history = await listAllRfqVendors((await listSRs()).map((s) => s.requestId));
  const stats = (vendorId: string) => {
    const replies = history.flatMap((h) => h.vendors.filter((v) => v.vendorId === vendorId && v.status === "RECEIVED" && h.rfq.sentAt).map((v) => ({ ms: new Date(v.receivedAt).getTime() - new Date(h.rfq.sentAt).getTime(), at: v.receivedAt })));
    if (replies.length === 0) return { avgReply: "—", lastQuote: "—" };
    const avg = replies.reduce((a, r) => a + r.ms, 0) / replies.length;
    const last = replies.map((r) => r.at).sort().pop()!;
    return { avgReply: fmtDuration(avg), lastQuote: fmtDate(last) };
  };
  const dl = defaultDeadline().quoteDeadline.slice(0, 16);
  return (
    <SelectVendors
      sr={sr}
      category={category}
      vendors={vendors.map((v) => ({ vendorId: v.vendorId, vendorName: v.vendorName, vendorEmail: v.vendorEmail, priority: v.priority, ...stats(v.vendorId) }))}
      defaultDeadline={dl}
      minDeadline={toMytIso().slice(0, 16)}
      taskOpen={taskOpen}
      opusDraftHtml={opusDraftHtml}
      standardDraftHtml={rfqEmailHtml(sr)}
      simulated={opusMode() === "simulated"}
    />
  );
}
