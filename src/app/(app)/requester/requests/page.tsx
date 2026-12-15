import MyRequests from "@/components/screens/MyRequests";
import { requireRole } from "@/lib/session";
import { REQ_FILTERS, requesterNextStep, requesterSRs } from "@/lib/views";
import { fmtDate } from "@/lib/format";

export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const user = await requireRole("requester");
  const { filter = "all" } = await searchParams;
  const current = REQ_FILTERS[filter] ? filter : "all";
  const mine = await requesterSRs(user);
  const match = (key: string) => (s: (typeof mine)[number]) => key === "all" || REQ_FILTERS[key]!.statuses.includes(s.status);
  const rows = await Promise.all(
    mine.filter(match(current)).map(async (s) => ({
      id: s.requestId,
      item: s.hardwareType || "Item not chosen",
      qty: s.quantity,
      submitted: s.submittedAt ? fmtDate(s.submittedAt) : "Not submitted",
      status: s.status,
      round: s.revisionRound,
      nextStep: await requesterNextStep(s),
      href: s.status === "DRAFT" ? `/requester/new?draft=${s.requestId}` : `/requester/requests/${s.requestId}`,
    })),
  );
  const filters = ["all", "action", "progress", "completed", "cancelled"].map((k) => ({ key: k, label: REQ_FILTERS[k]!.label, count: mine.filter(match(k)).length }));
  if (!["all", "action", "progress", "completed", "cancelled"].includes(current)) {
    filters.push({ key: current, label: REQ_FILTERS[current]!.label, count: rows.length });
  }
  const returned = mine.find((s) => s.status === "RETURNED");
  return (
    <MyRequests
      rows={rows}
      filters={filters}
      current={current}
      banner={returned ? { id: returned.requestId, hod: returned.lastReturnBy || returned.hodName, href: `/requester/requests/${returned.requestId}/revise` } : null}
    />
  );
}
