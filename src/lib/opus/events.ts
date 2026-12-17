import "server-only";
import type { Activity, ActorType, OpusEvent, PurchaseOrder, QuoteOption, ServiceRequest, SrStatus, TaskType } from "../types";
import {
  getPOForSR, getRfqBundle, getSR, markEventProcessed, poOps, rfqOps, writeSR,
} from "../repo";
import { TASK_STATUS } from "../rules";
import { nowIso } from "../format";
import type { WriteOp } from "../store/kv";

export const EVENT_TYPES = [
  "AI_REVIEW_COMPLETED", "TASK_CREATED", "RFQ_SENT", "QUOTE_RECEIVED", "REMINDER_SENT",
  "RFQ_CLOSED", "QUOTE_OPTION_SCORED", "PO_DRAFTED", "CASE_ENDED",
] as const;

export class EventError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const str = (e: OpusEvent, k: string) => (e[k] === undefined || e[k] === null ? "" : String(e[k]));
const num = (e: OpusEvent, k: string) => Number(e[k] ?? 0) || 0;
const bool = (e: OpusEvent, k: string) => e[k] === true || e[k] === "true";

function activity(sr: ServiceRequest, at: string, actorName: string, actorType: ActorType, action: string, comment = "", internal = false): Activity {
  return { requestId: sr.requestId, at, actorName, actorType, action, comment, ...(internal ? { internal: true } : {}) };
}

const TASK_ACTION: Record<TaskType, (sr: ServiceRequest, e: OpusEvent) => string> = {
  HOD_SR_REVIEW: (sr) => `Sent to ${sr.hodName} for review`,
  REQUESTER_REVISION: (sr) => `Sent back to ${sr.requesterName} to revise`,
  VENDOR_SELECTION: () => "Sent to IT Procurement to select vendors",
  VENDOR_CHOICE: () => "Sent to IT Procurement to choose the vendor",
  PO_FIRST_REVIEW: () => "PO sent to IT Procurement for first review",
  PO_HOD_REVISION: (sr) => `PO sent to ${sr.hodName} for revision`,
  PO_SECOND_REVIEW: () => "PO sent to IT Procurement for second review",
};

export interface EventResult {
  eventId: string;
  eventType: string;
  duplicate: boolean;
  requestId: string;
  status?: SrStatus;
}

/**
 * Applies one Opus event. Shared by POST /api/opus/events and the simulated-Opus client.
 * Status changes and their activity entries are written in one transaction.
 */
export async function handleOpusEvent(e: OpusEvent): Promise<EventResult> {
  if (!e || typeof e !== "object") throw new EventError("Body must be a flat JSON object");
  for (const [k, v] of Object.entries(e)) {
    if (v !== null && typeof v === "object") throw new EventError(`Field "${k}" is nested. Events must be flat JSON.`);
  }
  if (!e.eventId) throw new EventError("eventId is required");
  if (!EVENT_TYPES.includes(e.eventType as (typeof EVENT_TYPES)[number])) throw new EventError(`Unknown eventType "${e.eventType}"`);
  if (!e.requestId) throw new EventError("requestId is required");

  const sr = await getSR(String(e.requestId));
  if (!sr) throw new EventError(`Unknown requestId ${e.requestId}`, 404);

  // HOD approval (both rounds) arrives as an off-platform task (POST /api/opus/tasks, specs 02 and 04),
  // not as TASK_CREATED: accepting it here would leave the SR WITH_HOD with no Opus task to complete.
  // Checked before the event is marked processed, so a rejected event is not later treated as a duplicate.
  if (e.eventType === "TASK_CREATED" && str(e, "taskType") === "HOD_SR_REVIEW") {
    throw new EventError("HOD approval is an off-platform task: send it to POST /api/opus/tasks?taskType=WITH_HOD_R1 or WITH_HOD_R2", 409);
  }
  // Spec 03: the requester revision (only after a round-1 return) is an off-platform task too.
  if (e.eventType === "TASK_CREATED" && str(e, "taskType") === "REQUESTER_REVISION") {
    throw new EventError("The requester revision is an off-platform task: send it to POST /api/opus/tasks?taskType=RETURNED_R1", 409);
  }
  // Spec 05: vendor selection is an off-platform task too.
  if (e.eventType === "TASK_CREATED" && str(e, "taskType") === "VENDOR_SELECTION") {
    throw new EventError("Vendor selection is an off-platform task: send it to POST /api/opus/tasks?taskType=SELECT_VENDORS", 409);
  }
  // Spec 06: the scored options and the vendor choice arrive together as an off-platform task.
  if ((e.eventType === "TASK_CREATED" && str(e, "taskType") === "VENDOR_CHOICE") || e.eventType === "QUOTE_OPTION_SCORED") {
    throw new EventError("Quotation scores arrive with the vendor-choice off-platform task: send it to POST /api/opus/tasks?taskType=SCORES_READY", 409);
  }

  const first = await markEventProcessed(String(e.eventId));
  if (!first) return { eventId: e.eventId, eventType: e.eventType, duplicate: true, requestId: sr.requestId, status: sr.status };

  const at = str(e, "occurredAt") || nowIso();
  const acts: Activity[] = [];
  const extra: WriteOp[] = [];
  const next: ServiceRequest = { ...sr, updatedAt: at };

  const setStatus = (s: SrStatus, actorName: string, actorType: ActorType, action: string, comment = "") => {
    if (next.status !== s) {
      next.status = s;
      acts.push(activity(sr, at, actorName, actorType, action, comment));
    }
  };

  switch (e.eventType) {
    case "AI_REVIEW_COMPLETED": {
      Object.assign(next, {
        aiFieldsChecked: num(e, "aiFieldsChecked"),
        aiFieldsComplete: bool(e, "aiFieldsComplete"),
        aiIssueCount: num(e, "aiIssueCount"),
        aiChecksPassed: str(e, "aiChecksPassed"),
        aiNotes: str(e, "aiNotes"),
        aiSuggestion: str(e, "aiSuggestion"),
        aiReviewedAt: at,
      });
      const n = num(e, "aiIssueCount");
      acts.push(activity(sr, at, "AI agent", "AI_AGENT", "AI agent check complete",
        `${num(e, "aiFieldsChecked")} fields checked · ${n ? `${n} note${n > 1 ? "s" : ""}` : "no issues"}`));
      break;
    }
    case "TASK_CREATED": {
      const type = str(e, "taskType") as TaskType;
      if (!TASK_STATUS[type]) throw new EventError(`Unknown taskType "${type}"`);
      next.openTaskId = str(e, "opusTaskId");
      next.openTaskType = type;
      next.taskCreatedAt = at;
      if (e.revisionRound !== undefined && e.revisionRound !== "") next.revisionRound = num(e, "revisionRound");
      const round = type === "HOD_SR_REVIEW" ? (next.revisionRound ? "Round 2 of 2 · final" : "Round 1 of 2") : "";
      const target = TASK_STATUS[type];
      if (next.status !== target) {
        next.status = target;
        acts.push(activity(sr, at, "Opus", "OPUS", TASK_ACTION[type](sr, e), round));
      }
      if (type === "PO_HOD_REVISION" || type === "PO_SECOND_REVIEW" || type === "PO_FIRST_REVIEW") {
        const po = await getPOForSR(sr.requestId);
        if (po) {
          const st: PurchaseOrder["status"] = type === "PO_FIRST_REVIEW" ? "FIRST_REVIEW" : type === "PO_HOD_REVISION" ? "WITH_HOD" : "SECOND_REVIEW";
          if (po.status !== st && po.status !== "APPROVED" && po.status !== "CANCELLED") extra.push(...poOps({ ...po, status: st }));
        }
      }
      break;
    }
    case "RFQ_SENT": {
      const b = await getRfqBundle(sr.requestId);
      if (b) extra.push(...rfqOps.rfq({ ...b.rfq, sentAt: at }));
      const names = str(e, "vendorNames");
      const count = names ? names.split(",").length : b?.vendors.length ?? 0;
      next.openTaskId = "";
      next.openTaskType = "";
      next.status = "WAITING_FOR_QUOTES";
      acts.push(activity(sr, at, "Opus", "OPUS", `RFQ emailed to ${count} vendor${count === 1 ? "" : "s"}`, names));
      break;
    }
    case "QUOTE_RECEIVED": {
      const b = await getRfqBundle(sr.requestId);
      const v = b?.vendors.find((x) => x.vendorId === str(e, "vendorId"));
      if (!b || !v) throw new EventError("RFQ or vendor not found for this request", 404);
      extra.push(rfqOps.vendor({
        ...v, status: "RECEIVED", receivedAt: at, attachmentName: str(e, "attachmentName"),
        attachmentUrl: str(e, "attachmentUrl"), optionCount: num(e, "optionCount"), afterReminder: bool(e, "afterReminder"),
      }));
      acts.push(activity(sr, at, "Opus", "OPUS", `Quote received from ${v.vendorName}`, "", true));
      break;
    }
    case "REMINDER_SENT": {
      const b = await getRfqBundle(sr.requestId);
      if (!b) throw new EventError("RFQ not found for this request", 404);
      const ids = str(e, "vendorIds").split(",").map((s) => s.trim()).filter(Boolean);
      for (const v of b.vendors) if (ids.includes(v.vendorId)) extra.push(rfqOps.vendor({ ...v, remindersSent: v.remindersSent + 1 }));
      acts.push(activity(sr, at, "Opus Scheduler", "OPUS_SCHEDULER", `Reminder sent to ${ids.length} vendor${ids.length === 1 ? "" : "s"}`, str(e, "vendorNames")));
      break;
    }
    case "RFQ_CLOSED": {
      const b = await getRfqBundle(sr.requestId);
      const reason = (str(e, "closeReason") || "DEADLINE") as "DEADLINE" | "ALL_REPLIED" | "MANUAL";
      if (b) extra.push(...rfqOps.rfq({ ...b.rfq, closedAt: at, closeReason: reason }));
      const label = reason === "ALL_REPLIED" ? "all vendors replied" : reason === "MANUAL" ? `closed by ${str(e, "closedBy") || "IT Procurement"}` : "quote deadline passed";
      const replied = e.vendorsReplied !== undefined ? `${num(e, "vendorsReplied")} of ${num(e, "vendorsInvited")} vendors replied` : "";
      next.openTaskId = "";
      next.openTaskType = "";
      // A manual close is already recorded by the portal; only add an entry when Opus closes it.
      if (next.status !== "SCORING" || reason !== "MANUAL") acts.push(activity(sr, at, "Opus", "OPUS", `RFQ closed · ${label}`, replied));
      next.status = "SCORING";
      break;
    }
    case "QUOTE_OPTION_SCORED": {
      const b = await getRfqBundle(sr.requestId);
      const rfqId = str(e, "rfqId") || b?.rfq.rfqId || "";
      const o: QuoteOption = {
        optionId: str(e, "optionId"), rfqId, vendorId: str(e, "vendorId"), vendorName: str(e, "vendorName"),
        optionNumber: num(e, "optionNumber"), optionLabel: str(e, "optionLabel"), model: str(e, "model"),
        specification: str(e, "specification"), unitPrice: num(e, "unitPrice"), currency: str(e, "currency") || "MYR",
        vsPlaceholderPercent: num(e, "vsPlaceholderPercent"), leadTimeDays: num(e, "leadTimeDays"),
        warrantyYears: num(e, "warrantyYears"), validUntil: str(e, "validUntil"), stock: num(e, "stock"),
        quotationRef: str(e, "quotationRef"), attachmentName: str(e, "attachmentName"), score: num(e, "score"),
        scorePrice: num(e, "scorePrice"), scoreLeadTime: num(e, "scoreLeadTime"), scoreSpecFit: num(e, "scoreSpecFit"),
        scoreWarranty: num(e, "scoreWarranty"), scoreVendorPriority: num(e, "scoreVendorPriority"),
        scoreTerms: num(e, "scoreTerms"), flags: str(e, "flags"),
      };
      if (!o.optionId) throw new EventError("optionId is required");
      extra.push(rfqOps.option(o));
      const total = num(e, "optionTotal");
      if (total && o.optionNumber === total) {
        if (b) extra.push(...rfqOps.rfq({ ...b.rfq, scoredAt: at }));
        acts.push(activity(sr, at, "AI agent", "AI_AGENT", `Quotations scored · ${total} option${total === 1 ? "" : "s"}`));
      }
      break;
    }
    case "PO_DRAFTED": {
      const po: PurchaseOrder = {
        poId: str(e, "poId"), requestId: sr.requestId, status: "DRAFTED", poType: str(e, "poType"),
        companyCode: str(e, "companyCode"), purchasingGroup: str(e, "purchasingGroup"), vendorId: str(e, "vendorId"),
        vendorName: str(e, "vendorName"), vendorEmail: str(e, "vendorEmail"), plant: str(e, "plant"),
        accountAssignment: str(e, "accountAssignment") === "ASSET" ? "ASSET" : "COST_CENTRE",
        costCentre: str(e, "costCentre"), materialCode: str(e, "materialCode"), quantity: num(e, "quantity"),
        unitPrice: num(e, "unitPrice"), itemDetails: str(e, "itemDetails"), deliveryAddress: str(e, "deliveryAddress"),
        neededBy: str(e, "neededBy"), justification: sr.justification, subtotal: num(e, "subtotal"), sst: num(e, "sst"),
        total: num(e, "total"), quotationRef: str(e, "quotationRef"), quotationValidUntil: str(e, "quotationValidUntil"),
        attachmentName: str(e, "attachmentName"), aiChecks: str(e, "aiChecks"), draftedAt: at, approvedBy: "",
        approvedAt: "", pdfPath: "", itpComment: "", itpCommentBy: "", itpCommentAt: "", hodComment: "",
        hodRevisedAt: "", hodChangedFields: "", beforeHod: null, cancelComment: "", editedFields: "",
      };
      if (!po.poId) throw new EventError("poId is required");
      extra.push(...poOps(po));
      setStatus("PO_DRAFTING", "Opus", "OPUS", "PO drafting");
      acts.push(activity(sr, at, "AI agent", "AI_AGENT", `PO drafted · ${po.poId}`));
      break;
    }
    case "CASE_ENDED": {
      const outcome = str(e, "outcome") === "CANCELLED" ? "CANCELLED" : "COMPLETED";
      next.openTaskId = "";
      next.openTaskType = "";
      if (next.status !== outcome) {
        next.status = outcome;
        acts.push(activity(sr, at, "Opus", "OPUS", outcome === "COMPLETED" ? "Request completed" : "Request cancelled", str(e, "reason")));
      } else {
        acts.push(activity(sr, at, "Opus", "OPUS", outcome === "COMPLETED" ? "Workflow completed" : "Workflow ended · cancelled", str(e, "reason")));
      }
      break;
    }
  }

  await writeSR(next, acts, extra);
  return { eventId: e.eventId, eventType: e.eventType, duplicate: false, requestId: sr.requestId, status: next.status };
}

