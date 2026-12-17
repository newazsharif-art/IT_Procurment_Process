import "server-only";
import type { Activity, PurchaseOrder, Role, ServiceRequest, SrStatus } from "./types";
import { getActivity, getRfqBundle, listPOs, listSRs } from "./repo";
import { fmtDateTime, fmtShortDate, isSameMonthMyt } from "./format";
import { ITP_STATUSES, OPEN_STATUSES } from "./rules";
import type { DemoUser } from "./session";

export interface CountCard { label: string; count: number; href: string; tone: "primary" | "warning" | "success" | "error" | "secondary" | "tertiary" }
export interface PendingItem {
  sr: ServiceRequest;
  title: string;
  subtitle: string;
  chips: { label: string; tone: CountCard["tone"] | "neutral" }[];
  action: { label: string; href: string };
  since: string;
}
export interface ActivityWithTitle extends Activity { title: string }

const time = (s: ServiceRequest) => new Date(s.taskCreatedAt || s.updatedAt || s.submittedAt || s.createdAt).getTime();
const oldestFirst = (a: PendingItem, b: PendingItem) => time(a.sr) - time(b.sr);

export const srTitle = (s: ServiceRequest) => `${s.hardwareType || "Item not chosen"} × ${s.quantity}`;

/* ---------------- Requester ---------------- */

export const REQ_FILTERS: Record<string, { label: string; statuses: SrStatus[] }> = {
  all: { label: "All", statuses: [] },
  action: { label: "Needs my action", statuses: ["RETURNED", "DRAFT"] },
  progress: { label: "In progress", statuses: OPEN_STATUSES.filter((s) => s !== "RETURNED") },
  completed: { label: "Completed", statuses: ["COMPLETED"] },
  cancelled: { label: "Cancelled", statuses: ["CANCELLED"] },
  "with-hod": { label: "With HOD", statuses: ["WITH_HOD", "PO_WITH_HOD"] },
  "with-itp": { label: "With IT Procurement", statuses: ["RFQ_DRAFTING", "SELECT_VENDORS", "WAITING_FOR_QUOTES", "SCORING", "SCORES_READY", "PO_DRAFTING", "PO_FIRST_REVIEW", "PO_SECOND_REVIEW"] },
};

export async function requesterSRs(user: DemoUser) {
  return (await listSRs()).filter((s) => s.requesterEmail === user.email);
}

export async function requesterNextStep(s: ServiceRequest): Promise<string> {
  switch (s.status) {
    case "DRAFT": return "You · finish and submit";
    case "AI_REVIEW": return "AI agent · checking your request";
    case "WITH_HOD": return `${s.hodName} · round ${s.revisionRound + 1} of 2`;
    case "RETURNED": return "You · resubmit for round 2 of 2";
    case "RFQ_DRAFTING": return "Opus · drafting the RFQ email";
    case "SELECT_VENDORS": return "IT Procurement · choosing vendors";
    case "WAITING_FOR_QUOTES": {
      const b = await getRfqBundle(s.requestId);
      return b ? `IT Procurement · quote deadline ${fmtDateTime(b.rfq.quoteDeadline)}` : "IT Procurement · collecting quotes";
    }
    case "SCORING": return "AI agent · comparing quotations";
    case "SCORES_READY": return "IT Procurement · choosing the vendor";
    case "PO_DRAFTING": return "AI agent · drafting the PO";
    case "PO_FIRST_REVIEW": return "IT Procurement · reviewing the PO";
    case "PO_WITH_HOD": return `${s.hodName} · revising the PO`;
    case "PO_SECOND_REVIEW": return "IT Procurement · final PO review";
    case "COMPLETED": return "PO approved";
    case "CANCELLED": return "—";
  }
}

export async function requesterDashboard(user: DemoUser) {
  const mine = await requesterSRs(user);
  const n = (st: SrStatus[]) => mine.filter((s) => st.includes(s.status)).length;
  const cards: CountCard[] = [
    { label: "Returned to me", count: n(["RETURNED"]), href: "/requester/requests?filter=action", tone: "warning" },
    { label: "With HOD", count: n(REQ_FILTERS["with-hod"]!.statuses), href: "/requester/requests?filter=with-hod", tone: "secondary" },
    { label: "With IT Procurement", count: n(REQ_FILTERS["with-itp"]!.statuses), href: "/requester/requests?filter=with-itp", tone: "primary" },
    { label: "Completed", count: n(["COMPLETED"]), href: "/requester/requests?filter=completed", tone: "success" },
    { label: "Cancelled", count: n(["CANCELLED"]), href: "/requester/requests?filter=cancelled", tone: "error" },
  ];
  const pending: PendingItem[] = mine
    .filter((s) => s.status === "RETURNED" || s.status === "DRAFT")
    .map((s) => ({
      sr: s,
      title: `${s.requestId} · ${srTitle(s)}`,
      subtitle: s.status === "RETURNED" ? `Returned by ${s.lastReturnBy ?? s.hodName} · ${fmtDateTime(s.lastReturnAt)}` : `Draft saved ${fmtDateTime(s.updatedAt || s.createdAt)}`,
      chips: s.status === "RETURNED" ? [{ label: "Returned to requester · Round 1", tone: "warning" as const }, { label: "Last round", tone: "neutral" as const }] : [{ label: "Draft", tone: "neutral" as const }],
      action: s.status === "RETURNED" ? { label: "Revise", href: `/requester/requests/${s.requestId}/revise` } : { label: "Continue", href: `/requester/new?draft=${s.requestId}` },
      since: s.taskCreatedAt || s.updatedAt,
    }))
    .sort(oldestFirst);
  const activity = await recentActivity(mine, "requester");
  return { cards, pending, activity };
}

/* ---------------- HOD ---------------- */

export async function hodSRs(user: DemoUser) {
  return (await listSRs()).filter((s) => s.hodEmail === user.email);
}

export function aiChip(s: ServiceRequest): { label: string; tone: "success" | "tertiary" | "neutral" } {
  if (s.revisionRound >= 1) return { label: "Revision · not re-checked", tone: "neutral" };
  if (!s.aiReviewedAt) return { label: "AI check pending", tone: "neutral" };
  // Spec 02: the AI verdict sent with the HOD round-1 task.
  if (s.aiDecision === "PASSED") return { label: "AI: Passed", tone: "success" };
  if (s.aiDecision === "RETURN") return { label: "AI suggests: Return", tone: "tertiary" };
  if (s.aiReviewStatus === false) return { label: "AI review did not complete", tone: "neutral" };
  return s.aiIssueCount ? { label: `AI: ${s.aiIssueCount} note${s.aiIssueCount > 1 ? "s" : ""}`, tone: "tertiary" } : { label: "AI: no issues", tone: "success" };
}

export async function hodDashboard(user: DemoUser) {
  const mine = await hodSRs(user);
  const toReview = mine.filter((s) => s.status === "WITH_HOD");
  const poRevisions = mine.filter((s) => s.status === "PO_WITH_HOD");
  const cards: CountCard[] = [
    { label: "Requests to review", count: toReview.length, href: "/hod/approvals", tone: "primary" },
    { label: "Final-round requests", count: toReview.filter((s) => s.revisionRound >= 1).length, href: "/hod/approvals", tone: "warning" },
    { label: "PO revisions", count: poRevisions.length, href: "/hod/approvals?tab=po", tone: "secondary" },
    { label: "Approved this month", count: mine.filter((s) => isSameMonthMyt(s.hodApprovedAt)).length, href: "/hod/approvals?tab=history", tone: "success" },
    { label: "Returned this month", count: mine.filter((s) => isSameMonthMyt(s.lastReturnAt)).length, href: "/hod/approvals?tab=history", tone: "error" },
  ];
  const pos = await listPOs(poRevisions.map((s) => s.requestId));
  const pending: PendingItem[] = [
    ...toReview.map((s) => {
      const ai = aiChip(s);
      return {
        sr: s,
        title: `${s.requestId} · ${srTitle(s)}`,
        subtitle: `${s.requesterName} · ${s.departmentName}`,
        chips: [{ label: "With HOD", tone: "secondary" as const }, ai, ...(s.revisionRound >= 1 ? [{ label: "Final round", tone: "warning" as const }] : [])],
        action: { label: "Review", href: `/hod/requests/${s.requestId}` },
        since: s.taskCreatedAt || s.submittedAt,
      };
    }),
    ...poRevisions.map((s) => {
      const po = pos.find((p) => p.requestId === s.requestId);
      return {
        sr: s,
        title: `${po?.poId ?? "PO"} · ${srTitle(s)}`,
        subtitle: `Revision requested by ${po?.itpCommentBy || "IT Procurement"}`,
        chips: [{ label: "Revision requested", tone: "warning" as const }],
        action: { label: "Revise", href: po ? `/hod/po/${po.poId}` : "/hod/approvals?tab=po" },
        since: s.taskCreatedAt || s.updatedAt,
      };
    }),
  ].sort(oldestFirst);
  const activity = await recentActivity(mine.filter((s) => s.status !== "DRAFT"), "hod");
  return { cards, pending, activity, toReview, poRevisions, pos };
}

/* ---------------- IT Procurement ---------------- */

export const ITP_VIEWS: Record<string, { title: string; statuses: SrStatus[] }> = {
  queue: { title: "Work queue", statuses: ITP_STATUSES },
  rfqs: { title: "RFQs", statuses: ["RFQ_DRAFTING", "SELECT_VENDORS", "WAITING_FOR_QUOTES", "SCORING"] },
  quotations: { title: "Quotations", statuses: ["SCORES_READY", "PO_DRAFTING"] },
  "purchase-orders": { title: "Purchase orders", statuses: ["PO_FIRST_REVIEW", "PO_WITH_HOD", "PO_SECOND_REVIEW"] },
};

export interface QueueRow {
  sr: ServiceRequest;
  stage: string;
  since: string;
  action: { label: string; href: string };
  po?: PurchaseOrder;
}

export async function itpQueue(statuses: SrStatus[] = ITP_STATUSES): Promise<QueueRow[]> {
  const all = (await listSRs()).filter((s) => statuses.includes(s.status));
  const pos = await listPOs(all.map((s) => s.requestId));
  const rows: QueueRow[] = [];
  for (const s of all) {
    const po = pos.find((p) => p.requestId === s.requestId);
    const id = s.requestId;
    let stage = "";
    let since = `Since ${fmtDateTime(s.taskCreatedAt || s.updatedAt)}`;
    let action = { label: "View", href: `/itp/requests/${id}/rfq` };
    switch (s.status) {
      case "RFQ_DRAFTING":
        stage = `Approved by ${s.hodName} · Opus drafting the RFQ email`;
        action = { label: "View", href: `/itp/requests/${id}/vendors` };
        break;
      case "SELECT_VENDORS":
        stage = `Select vendors · approved by ${s.hodName}`;
        action = { label: "Select vendors", href: `/itp/requests/${id}/vendors` };
        break;
      case "WAITING_FOR_QUOTES": {
        const b = await getRfqBundle(id);
        const got = b?.vendors.filter((v) => v.status === "RECEIVED").length ?? 0;
        stage = `Waiting for quotes · ${got} of ${b?.vendors.length ?? 0}`;
        if (b) since = `Due ${fmtDateTime(b.rfq.quoteDeadline)}`;
        action = { label: "Track RFQ", href: `/itp/requests/${id}/rfq` };
        break;
      }
      case "SCORING":
        stage = "RFQ closed · AI agent scoring";
        action = { label: "Track RFQ", href: `/itp/requests/${id}/rfq` };
        break;
      case "SCORES_READY":
        stage = "Scores ready · choose vendor";
        action = { label: "Choose vendor", href: `/itp/requests/${id}/quotations` };
        break;
      case "PO_DRAFTING":
        stage = "Vendor chosen · AI agent drafting the PO";
        action = { label: "View quotes", href: `/itp/requests/${id}/quotations` };
        break;
      case "PO_FIRST_REVIEW":
        stage = "PO drafted by AI · first review";
        action = { label: "Review PO", href: po ? `/itp/po/${po.poId}` : "#" };
        break;
      case "PO_WITH_HOD":
        stage = `PO with ${s.hodName} for revision`;
        action = { label: "View PO", href: po ? `/itp/po/${po.poId}` : "#" };
        break;
      case "PO_SECOND_REVIEW":
        stage = "Back from HOD · second review";
        action = { label: "Review PO", href: po ? `/itp/po/${po.poId}` : "#" };
        break;
    }
    rows.push({ sr: s, stage, since, action, po });
  }
  return rows.sort((a, b) => time(a.sr) - time(b.sr));
}

export async function itpDashboard() {
  const all = await listSRs();
  const n = (st: SrStatus[]) => all.filter((s) => st.includes(s.status)).length;
  const approvedPos = (await listPOs(all.map((s) => s.requestId))).filter((p) => p.status === "APPROVED" && isSameMonthMyt(p.approvedAt));
  const cards: CountCard[] = [
    { label: "Select vendors", count: n(["SELECT_VENDORS"]), href: "/itp/rfqs", tone: "primary" },
    { label: "Waiting for quotes", count: n(["WAITING_FOR_QUOTES", "SCORING"]), href: "/itp/rfqs", tone: "warning" },
    { label: "Scores ready", count: n(["SCORES_READY"]), href: "/itp/quotations", tone: "tertiary" },
    { label: "PO to review", count: n(["PO_FIRST_REVIEW", "PO_SECOND_REVIEW"]), href: "/itp/purchase-orders", tone: "secondary" },
    { label: "POs approved this month", count: approvedPos.length, href: "/itp/purchase-orders?approved=1", tone: "success" },
  ];
  const rows = await itpQueue(["SELECT_VENDORS", "SCORES_READY", "PO_FIRST_REVIEW", "PO_SECOND_REVIEW"]);
  const pending: PendingItem[] = rows.map((r) => ({
    sr: r.sr,
    title: `${r.po && r.sr.status.startsWith("PO_") ? r.po.poId + " · " : ""}${r.sr.requestId} · ${srTitle(r.sr)}`,
    subtitle: `${r.sr.requesterName} · ${r.stage}`,
    chips: [
      r.sr.status === "SELECT_VENDORS" ? { label: "Select vendors", tone: "primary" as const }
        : r.sr.status === "SCORES_READY" ? { label: "Scores ready", tone: "tertiary" as const }
        : r.sr.status === "PO_FIRST_REVIEW" ? { label: "First review", tone: "secondary" as const }
        : { label: "Back from HOD", tone: "warning" as const },
    ],
    action: r.action,
    since: r.sr.taskCreatedAt || r.sr.updatedAt,
  }));
  const activity = await recentActivity(all.filter((s) => s.status !== "DRAFT" && s.status !== "AI_REVIEW"), "itp");
  return { cards, pending, activity, approvedPos };
}

/* ---------------- Badges and activity ---------------- */

export async function navBadges(role: Role, user: DemoUser): Promise<Record<string, number>> {
  const all = await listSRs();
  if (role === "requester") {
    return { "/requester/requests": all.filter((s) => s.requesterEmail === user.email && (s.status === "RETURNED" || s.status === "DRAFT")).length };
  }
  if (role === "hod") {
    const mine = all.filter((s) => s.hodEmail === user.email);
    return {
      "/hod/approvals": mine.filter((s) => s.status === "WITH_HOD").length,
      "/hod/approvals?tab=po": mine.filter((s) => s.status === "PO_WITH_HOD").length,
    };
  }
  const n = (st: SrStatus[]) => all.filter((s) => st.includes(s.status)).length;
  return {
    "/itp/queue": n(ITP_STATUSES),
    "/itp/quotations": n(["SCORES_READY"]),
    "/itp/purchase-orders": n(["PO_FIRST_REVIEW", "PO_SECOND_REVIEW"]),
  };
}

export async function recentActivity(srs: ServiceRequest[], role: Role, limit = 8): Promise<ActivityWithTitle[]> {
  const lists = await Promise.all(srs.map(async (s) => (await getActivity(s.requestId)).slice(0, 6).map((a) => ({ ...a, title: `${s.requestId} · ${srTitle(s)}` }))));
  return lists
    .flat()
    .filter((a) => role === "itp" || !a.internal)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, limit);
}

export function visibleActivity(list: Activity[], role: Role) {
  return list.filter((a) => role === "itp" || !a.internal);
}

export { fmtShortDate };
