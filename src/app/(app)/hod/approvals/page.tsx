import ApprovalsInbox from "@/components/screens/ApprovalsInbox";
import { requireRole } from "@/lib/session";
import { aiChip, hodSRs, srTitle } from "@/lib/views";
import { listPOs } from "@/lib/repo";
import { fmtDateTime, isSameMonthMyt, money } from "@/lib/format";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireRole("hod");
  const { tab } = await searchParams;
  const mine = await hodSRs(user);
  const waiting = mine.filter((s) => s.status === "WITH_HOD").sort((a, b) => (a.taskCreatedAt || a.submittedAt).localeCompare(b.taskCreatedAt || b.submittedAt));
  const poSrs = mine.filter((s) => s.status === "PO_WITH_HOD");
  const pos = await listPOs(poSrs.map((s) => s.requestId));
  const history = mine
    .flatMap((s) => [
      ...(isSameMonthMyt(s.hodApprovedAt) ? [{ s, decision: "Approved", tone: "success" as const, at: s.hodApprovedAt! }] : []),
      ...(isSameMonthMyt(s.lastReturnAt) ? [{ s, decision: s.status === "CANCELLED" && s.revisionRound >= 1 ? "Returned · cancelled" : "Returned", tone: "warning" as const, at: s.lastReturnAt! }] : []),
    ])
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <ApprovalsInbox
      tab={tab === "po" ? "po" : tab === "history" ? "history" : "sr"}
      srRows={waiting.map((s) => ({
        id: s.requestId, item: srTitle(s), requester: s.requesterName, department: s.departmentName, estimate: money(s.estimatedTotal),
        ai: aiChip(s), round: s.revisionRound >= 1 ? "2 of 2 · final" : "1 of 2", final: s.revisionRound >= 1, received: fmtDateTime(s.taskCreatedAt || s.submittedAt),
      }))}
      poRows={pos.map((p) => {
        const s = poSrs.find((x) => x.requestId === p.requestId)!;
        return { poId: p.poId, requestId: p.requestId, item: srTitle(s), sentBy: p.itpCommentBy || "IT Procurement", comment: p.itpComment, received: fmtDateTime(p.itpCommentAt || s.taskCreatedAt) };
      })}
      history={history.map((h) => ({ id: h.s.requestId, item: srTitle(h.s), requester: h.s.requesterName, decision: h.decision, tone: h.tone, at: fmtDateTime(h.at), href: `/hod/requests/${h.s.requestId}` }))}
    />
  );
}
