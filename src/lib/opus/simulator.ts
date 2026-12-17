import "server-only";
/**
 * SIMULATED OPUS. Used only when OPUS_BASE_URL is not set.
 * Builds the flat-JSON events that the real Opus workflows would send back after each
 * portal call, so they can be fed through the same handler as POST /api/opus/events.
 */
import type { OpusEvent, ServiceRequest } from "../types";
import {
  getChoice, getCompanies, getHardware, getPeople, getRfqBundle, getSR, getVendorPriority, getVendors, nextSeq,
} from "../repo";
import { draftPo, generateAiDecision, generateVendorQuotes, scoreQuotes, type RawQuote } from "./generators";
import { nowIso } from "../format";
import type { CallId } from "./client";

let counter = 0;
const evtId = () => `sim-${Date.now().toString(36)}-${(++counter).toString(36)}`;
const taskId = () => `task-sim-${Math.random().toString(16).slice(2, 6)}`;

type Flat = Record<string, string | number | boolean>;

function ev(sr: ServiceRequest, eventType: string, fields: Flat = {}): OpusEvent {
  return { eventId: evtId(), eventType, requestId: sr.requestId, occurredAt: nowIso(), ...fields } as OpusEvent;
}

const ITP = { name: "Priya Nair", email: "priya.nair@company.example" };

function taskEvent(sr: ServiceRequest, taskType: string, assigneeName: string, assigneeEmail: string, revisionRound = sr.revisionRound) {
  return ev(sr, "TASK_CREATED", { opusTaskId: taskId(), taskType, assigneeName, assigneeEmail, revisionRound });
}

const RECENT_AVERAGE: Record<string, number> = { "Wireless headset": 240, "27-inch monitor": 860, "Webcam (1080p)": 210 };

/**
 * The AI review node's result (aiReviewStatus, aiDecision, aiComment), as Opus sends it inside the
 * HOD round-1 off-platform task (spec 02). The dispatch itself is built in tasks.ts.
 */
export async function simulatedAiResult(sr: ServiceRequest) {
  const people = await getPeople();
  const requester = people.find((p) => p.email === sr.requesterEmail);
  return generateAiDecision(sr, {
    recentAverage: RECENT_AVERAGE[sr.hardwareType],
    hodIsRequesterHod: !requester || requester.hodEmail === sr.hodEmail,
  });
}

async function priorityFn(sr: ServiceRequest) {
  const hw = (await getHardware()).find((h) => h.hardwareType === sr.hardwareType);
  const pri = hw ? await getVendorPriority(hw.category) : [];
  return (vid: string) => pri.find((p) => p.vendorId === vid)?.priority ?? 9;
}

/** Vendor reply events for the next waiting vendor (in priority order). */
async function vendorReplyEvent(sr: ServiceRequest): Promise<{ event: OpusEvent | null; allReplied: boolean }> {
  const b = await getRfqBundle(sr.requestId);
  if (!b) return { event: null, allReplied: false };
  const prio = await priorityFn(sr);
  const waiting = b.vendors.filter((v) => v.status === "WAITING").sort((a, z) => prio(a.vendorId) - prio(z.vendorId));
  const v = waiting[0];
  if (!v) return { event: null, allReplied: true };
  const vendors = await getVendors();
  const vendor = vendors.find((x) => x.vendorId === v.vendorId)!;
  const at = nowIso();
  const q = generateVendorQuotes(sr, vendor, at);
  return {
    event: ev(sr, "QUOTE_RECEIVED", {
      rfqId: b.rfq.rfqId, occurredAt: at, vendorId: v.vendorId, vendorName: v.vendorName, vendorEmail: v.vendorEmail,
      attachmentName: q[0]!.attachmentName, attachmentUrl: "", optionCount: q.length, afterReminder: v.remindersSent > 0,
    }),
    allReplied: waiting.length === 1,
  };
}

/**
 * Scoring events: optional RFQ_CLOSED, one QUOTE_OPTION_SCORED per option, then TASK_CREATED VENDOR_CHOICE.
 * `extraReceived` lets the caller include a reply that is about to be applied in the same batch.
 */
async function scoringEvents(sr: ServiceRequest, close: null | { reason: "DEADLINE" | "ALL_REPLIED" | "MANUAL"; closedBy?: string }, extraReceived?: OpusEvent): Promise<OpusEvent[]> {
  const b = await getRfqBundle(sr.requestId);
  if (!b) return [];
  const vendors = await getVendors();
  const received = b.vendors
    .map((v) => (extraReceived && extraReceived.vendorId === v.vendorId ? { ...v, status: "RECEIVED" as const, receivedAt: String(extraReceived.occurredAt), afterReminder: !!extraReceived.afterReminder } : v))
    .filter((v) => v.status === "RECEIVED");
  const raw: RawQuote[] = received.flatMap((v) =>
    generateVendorQuotes(sr, vendors.find((x) => x.vendorId === v.vendorId)!, v.receivedAt).map((q) => ({ ...q, afterReminder: v.afterReminder })),
  );
  const at = nowIso();
  const options = scoreQuotes(sr, b.rfq.rfqId, raw, await priorityFn(sr), at);
  const out: OpusEvent[] = [];
  if (close) {
    out.push(ev(sr, "RFQ_CLOSED", {
      rfqId: b.rfq.rfqId, closeReason: close.reason, closedBy: close.closedBy ?? "", vendorsInvited: b.vendors.length,
      vendorsReplied: received.length, optionCount: options.length,
    }));
  }
  options.forEach((o) => {
    out.push(ev(sr, "QUOTE_OPTION_SCORED", {
      rfqId: o.rfqId, optionId: o.optionId, optionNumber: o.optionNumber, optionTotal: options.length, vendorId: o.vendorId,
      vendorName: o.vendorName, optionLabel: o.optionLabel, model: o.model, specification: o.specification,
      unitPrice: o.unitPrice, currency: "MYR", vsPlaceholderPercent: o.vsPlaceholderPercent, leadTimeDays: o.leadTimeDays,
      warrantyYears: o.warrantyYears, validUntil: o.validUntil, stock: o.stock, quotationRef: o.quotationRef,
      attachmentName: o.attachmentName, score: o.score, scorePrice: o.scorePrice, scoreLeadTime: o.scoreLeadTime,
      scoreSpecFit: o.scoreSpecFit, scoreWarranty: o.scoreWarranty, scoreVendorPriority: o.scoreVendorPriority,
      scoreTerms: o.scoreTerms, flags: o.flags,
    }));
  });
  out.push(taskEvent(sr, "VENDOR_CHOICE", ITP.name, ITP.email));
  return out;
}

async function poDraftEvents(sr: ServiceRequest): Promise<OpusEvent[]> {
  const choice = await getChoice(sr.requestId);
  const b = await getRfqBundle(sr.requestId);
  const opt = b?.options.find((o) => o.optionId === choice?.optionId);
  if (!choice || !opt) return [];
  const vendor = (await getVendors()).find((v) => v.vendorId === opt.vendorId)!;
  const hw = (await getHardware()).find((h) => h.hardwareType === sr.hardwareType);
  const company = (await getCompanies()).find((c) => c.companyName === sr.companyName);
  const poId = `PO-DEMO-${String(await nextSeq("po")).padStart(4, "0")}`;
  const po = draftPo(poId, sr, opt, vendor, hw, company, nowIso());
  return [
    ev(sr, "PO_DRAFTED", {
      poId, poType: po.poType, companyCode: po.companyCode, purchasingGroup: po.purchasingGroup, vendorId: po.vendorId,
      vendorName: po.vendorName, vendorEmail: po.vendorEmail, plant: po.plant, accountAssignment: po.accountAssignment,
      costCentre: po.costCentre, materialCode: po.materialCode, quantity: po.quantity, unitPrice: po.unitPrice,
      itemDetails: po.itemDetails, deliveryAddress: po.deliveryAddress, neededBy: po.neededBy, subtotal: po.subtotal,
      sstRate: 0.08, sst: po.sst, total: po.total, quotationRef: po.quotationRef,
      quotationValidUntil: po.quotationValidUntil, attachmentName: po.attachmentName, aiChecks: po.aiChecks,
    }),
    taskEvent(sr, "PO_FIRST_REVIEW", ITP.name, ITP.email),
  ];
}

/** Events Opus would send after a portal → Opus call. */
export async function simulateCall(call: CallId, payload: Flat): Promise<OpusEvent[]> {
  const sr = await getSR(String(payload.requestId));
  if (!sr) return [];
  switch (call) {
    // A2: Opus answers a started case with the HOD off-platform task, not an event (tasks.ts).
    case "A2": return [];
    case "B":
      // Approve: the Email RFQ Generator runs and Opus dispatches the SELECT_VENDORS off-platform task
      // (tasks.ts, spec 05), not an event.
      if (payload.decision === "APPROVE") return [];
      if (Number(payload.revisionRound) >= 1) return [ev(sr, "CASE_ENDED", { outcome: "CANCELLED", reason: "Returned twice by the HOD" })];
      // Round-1 return: Opus dispatches the RETURNED_R1 off-platform task (tasks.ts, spec 03), not an event.
      return [];
    // C: the requester revision is completed through its off-platform task; Opus answers with the
    // WITH_HOD_R2 dispatch (tasks.ts, spec 04), not an event.
    case "C": return [];
    case "D":
      return [ev(sr, "RFQ_SENT", {
        rfqId: String(payload.rfqId), vendorIds: String(payload.vendorIds), vendorNames: String(payload.vendorNames),
        quoteDeadline: String(payload.quoteDeadline), reminderAt: String(payload.reminderAt),
      })];
    case "E": {
      const b = await getRfqBundle(sr.requestId);
      // The no-quote path is out of scope: if nobody has replied, simulate one reply first.
      if (b && !b.vendors.some((v) => v.status === "RECEIVED")) {
        const { event } = await vendorReplyEvent(sr);
        if (event) return [event, ...(await scoringEvents(sr, { reason: "MANUAL", closedBy: String(payload.closedBy) }, event))];
      }
      return scoringEvents(sr, { reason: "MANUAL", closedBy: String(payload.closedBy) });
    }
    case "F": return poDraftEvents(sr);
    case "G":
      if (payload.decision === "APPROVE") return [ev(sr, "CASE_ENDED", { outcome: "COMPLETED", reason: "PO approved in first review" })];
      return [taskEvent(sr, "PO_HOD_REVISION", sr.hodName, sr.hodEmail)];
    case "H": return [taskEvent(sr, "PO_SECOND_REVIEW", ITP.name, ITP.email)];
    case "I":
      if (payload.decision === "APPROVE") return [ev(sr, "CASE_ENDED", { outcome: "COMPLETED", reason: "PO approved in second review" })];
      return [ev(sr, "CASE_ENDED", { outcome: "CANCELLED", reason: "PO cancelled in second review" })];
  }
  return [];
}

export type SimAction = "vendor-reply" | "reminder" | "advance";

/** Demo helpers for steps Opus does on its own schedule (vendor replies, reminders, AI work). */
export async function simulateAction(srId: string, action: SimAction): Promise<OpusEvent[]> {
  const sr = await getSR(srId);
  if (!sr) return [];
  if (action === "reminder") {
    const b = await getRfqBundle(srId);
    const waiting = b?.vendors.filter((v) => v.status === "WAITING") ?? [];
    if (!b || waiting.length === 0 || sr.status !== "WAITING_FOR_QUOTES") return [];
    return [ev(sr, "REMINDER_SENT", {
      rfqId: b.rfq.rfqId, vendorIds: waiting.map((v) => v.vendorId).join(", "), vendorNames: waiting.map((v) => v.vendorName).join(", "),
    })];
  }
  if (action === "vendor-reply" || (action === "advance" && sr.status === "WAITING_FOR_QUOTES")) {
    if (sr.status !== "WAITING_FOR_QUOTES") return [];
    const { event, allReplied } = await vendorReplyEvent(sr);
    if (!event) return [];
    return allReplied ? [event, ...(await scoringEvents(sr, { reason: "ALL_REPLIED" }, event))] : [event];
  }
  switch (sr.status) {
    // AI_REVIEW is advanced by simulateHodTaskDispatch (tasks.ts), from the demo/simulate route.
    case "SCORING": return scoringEvents(sr, null);
    case "PO_DRAFTING": return poDraftEvents(sr);
  }
  return [];
}
