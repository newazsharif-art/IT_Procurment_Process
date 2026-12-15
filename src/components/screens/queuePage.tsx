import WorkQueue from "./WorkQueue";
import { requireRole } from "@/lib/session";
import { ITP_VIEWS, itpQueue, srTitle } from "@/lib/views";
import { listPOs, listSRs } from "@/lib/repo";
import { opusMode } from "@/lib/opus/client";
import { fmtDateTime, moneyPo } from "@/lib/format";
import type { SrStatus } from "@/lib/types";

/** Shared server renderer for P1 and its filtered views (RFQs, Quotations, Purchase orders). */
export async function renderQueue(view: keyof typeof ITP_VIEWS) {
  await requireRole("itp");
  const cfg = ITP_VIEWS[view]!;
  const all = await listSRs();
  const n = (st: SrStatus[]) => all.filter((s) => st.includes(s.status)).length;
  const rows = await itpQueue(cfg.statuses);
  const approved = view === "purchase-orders"
    ? (await listPOs(all.map((s) => s.requestId))).filter((p) => p.status === "APPROVED").sort((a, b) => b.approvedAt.localeCompare(a.approvedAt))
    : undefined;
  const subtitles: Record<string, string> = {
    queue: "All open items for IT Procurement, oldest first.",
    rfqs: "Requests waiting for vendor selection, collecting quotes, or being scored.",
    quotations: "Scored quotations waiting for your vendor choice, and POs being drafted.",
    "purchase-orders": "POs drafted by the AI agent for first review, with the HOD, or back for second review.",
  };
  return (
    <WorkQueue
      title={cfg.title}
      subtitle={subtitles[view] ?? ""}
      simulated={opusMode() === "simulated"}
      cards={[
        { label: "Select vendors", count: n(["SELECT_VENDORS"]), href: "/itp/rfqs", tone: "primary" },
        { label: "Waiting for quotes", count: n(["WAITING_FOR_QUOTES", "SCORING"]), href: "/itp/rfqs", tone: "warning" },
        { label: "Scores ready (choose vendor)", count: n(["SCORES_READY"]), href: "/itp/quotations", tone: "tertiary" },
        { label: "PO to review", count: n(["PO_FIRST_REVIEW", "PO_SECOND_REVIEW"]), href: "/itp/purchase-orders", tone: "secondary" },
      ]}
      rows={rows.map((r) => ({
        id: r.sr.requestId, item: srTitle(r.sr), requester: r.sr.requesterName, department: r.sr.departmentName,
        status: r.sr.status, stage: r.stage, since: r.since, action: r.action,
      }))}
      approved={approved?.map((p) => ({ poId: p.poId, requestId: p.requestId, vendor: p.vendorName, total: moneyPo(p.total), approvedAt: fmtDateTime(p.approvedAt) }))}
    />
  );
}
