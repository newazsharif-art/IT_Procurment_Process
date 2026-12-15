import "server-only";
/**
 * Portal-side actions: validate the human decision, store it (status + activity in one
 * transaction), then call Opus (live or simulated) through the Opus client.
 */
import type { Activity, PurchaseOrder, RfqVendor, ServiceRequest, Vendor } from "./types";
import type { DemoUser } from "./session";
import {
  choiceOp, getHardware, getOpusTask, getPeople, getPO, getRfqBundle, getRfqId, getSR, getVendorPriority, getVendors, nextSeq,
  opusTaskOps, poOps, rfqOps, writeSR,
} from "./repo";
import { callOpus, executeCase, initiateCase, OpusCallbackError, OpusCaseError } from "./opus/client";
import {
  completeHodReviewR1, completeRequesterRevisionR1, simulateAfterHodReviewR1, simulateAfterRequesterRevisionR1,
  simulateHodTaskDispatch,
} from "./opus/tasks";
import { srCaseFields } from "./opus/fields";
import { accountAssignmentFor, CHOICE_REASONS, EMAIL_RE, estimate, parseEmails, poTotals } from "./rules";
import { addDaysYmd, fmtDate, fmtDateTime, nowIso, todayMyt, toMytIso } from "./format";
import { rfqVendorFrom } from "./opus/generators";
import { storePoPdf } from "./pdf/store";

export class ApiError extends Error {
  constructor(
    public status: number, message: string, public fields?: Record<string, string>,
    /** Extra top-level keys for the JSON error body (e.g. the requestId of a saved draft). */
    public extra?: Record<string, unknown>,
  ) { super(message); }
}

const act = (sr: ServiceRequest, actorName: string, action: string, comment = "", at = nowIso()): Activity => ({
  requestId: sr.requestId, at, actorName, actorType: "PERSON", action, comment,
});

/* ------------------------------------------------------------------ */
/* R1 · New request                                                    */
/* ------------------------------------------------------------------ */

export interface RequestInput {
  country: string;
  businessUnit: string;
  companyName: string;
  departmentName: string;
  costCentre: string;
  requestType: string;
  hardwareType: string;
  quantity: number;
  requestedFor: string;
  description: string;
  deliveryAddress: string;
  neededBy: string;
  hodEmail: string;
  justification: string;
}

function validateRequest(i: Partial<RequestInput>, partial = false): Record<string, string> {
  const e: Record<string, string> = {};
  const req = (k: keyof RequestInput, label: string) => {
    if (!partial && !String(i[k] ?? "").trim()) e[k] = `${label} is required`;
  };
  req("country", "Country"); req("businessUnit", "Business unit"); req("companyName", "Company");
  req("departmentName", "Department"); req("costCentre", "Cost centre"); req("requestType", "Request type");
  req("hardwareType", "Hardware type"); req("requestedFor", "Requested for"); req("deliveryAddress", "Delivery address");
  req("neededBy", "Needed by"); req("hodEmail", "HOD"); req("justification", "Justification");
  const q = Number(i.quantity);
  if (!partial || i.quantity !== undefined) {
    if (!Number.isInteger(q) || q < 1) e.quantity = "Enter a whole number of 1 or more";
  }
  if (i.requestedFor?.trim()) {
    const bad = parseEmails(i.requestedFor).filter((x) => !EMAIL_RE.test(x));
    if (bad.length) e.requestedFor = `Not a valid email: ${bad.join(", ")}`;
  }
  if ((i.description ?? "").length > 1000) e.description = "Use 1,000 characters or fewer";
  if (i.neededBy && i.neededBy <= todayMyt()) e.neededBy = "Choose a date later than today";
  return e;
}

async function buildSR(user: DemoUser, input: Partial<RequestInput>, base: ServiceRequest | null, id: string): Promise<ServiceRequest> {
  const hw = (await getHardware()).find((h) => h.hardwareType === input.hardwareType);
  const hod = (await getPeople()).find((p) => p.email === input.hodEmail);
  const now = nowIso();
  const quantity = Math.max(0, Math.floor(Number(input.quantity) || 0));
  return {
    ...(base ?? {
      requestId: id, status: "DRAFT", revisionRound: 0, createdAt: now, submittedAt: "", aiFieldsChecked: 0,
      aiIssueCount: 0, aiFieldsComplete: false, aiChecksPassed: "", aiNotes: "", aiSuggestion: "", aiReviewedAt: "",
      opusCaseId: "", openTaskId: "", openTaskType: "", taskCreatedAt: "", previousVersion: null, changedFields: "",
    }),
    requesterName: user.name,
    requesterEmail: user.email,
    country: input.country ?? "",
    businessUnit: input.businessUnit ?? "",
    companyName: input.companyName ?? "",
    departmentName: input.departmentName ?? "",
    costCentre: (input.costCentre ?? "").trim(),
    requestType: input.requestType ?? "",
    hardwareType: hw?.hardwareType ?? "",
    placeholderUnitPrice: hw?.placeholderUnitPrice ?? 0,
    currency: "MYR",
    quantity,
    estimatedTotal: estimate(quantity, hw?.placeholderUnitPrice ?? 0),
    requestedFor: parseEmails(input.requestedFor ?? "").join(", "),
    description: (input.description ?? "").trim(),
    deliveryAddress: (input.deliveryAddress ?? "").trim(),
    neededBy: input.neededBy ?? "",
    hodName: hod?.name ?? "",
    hodEmail: hod?.email ?? "",
    justification: (input.justification ?? "").trim(),
    updatedAt: now,
  } as ServiceRequest;
}

export async function saveRequest(user: DemoUser, input: Partial<RequestInput>, draftId: string | null, submit: boolean) {
  const errors = validateRequest(input, !submit);
  if (Object.keys(errors).length) throw new ApiError(422, "Check the highlighted fields", errors);
  let base: ServiceRequest | null = null;
  if (draftId) {
    base = await getSR(draftId);
    if (!base || base.requesterEmail !== user.email) throw new ApiError(404, "Draft not found");
    if (base.status !== "DRAFT") throw new ApiError(409, `${draftId} has already been submitted`);
  }
  const id = base?.requestId ?? `SR-${await nextSeq("sr")}`;
  const sr = await buildSR(user, input, base, id);
  if (!submit) {
    await writeSR(sr, base ? [] : [act(sr, user.name, "Draft saved")]);
    return { requestId: id, status: sr.status };
  }
  if (!sr.hardwareType) throw new ApiError(422, "Check the highlighted fields", { hardwareType: "Choose a hardware type" });
  return submitToOpus(user, sr, !base);
}

/** Call A (specs/01-spec-newSR.md): save as draft → initiate case → keep case id → execute case → AI_REVIEW. */
async function submitToOpus(user: DemoUser, draft: ServiceRequest, isNew: boolean) {
  const id = draft.requestId;
  // 1. Persist as a draft first, so nothing is lost if Opus fails.
  await writeSR(draft, isNew ? [act(draft, user.name, "Draft saved")] : []);
  let sr = draft;
  try {
    // 2. Initiate the case, unless an earlier attempt already did (no orphan cases on retry).
    if (!sr.opusCaseId) {
      const caseId = await initiateCase(
        id,
        `${id} · ${sr.hardwareType} × ${sr.quantity}`,
        `New IT service request ${id} from ${sr.requesterName}`,
      );
      sr = { ...sr, opusCaseId: caseId, updatedAt: nowIso() };
      await writeSR(sr);
    }
    // 3. Execute the case with all SR fields + the case id.
    const now = nowIso();
    await executeCase(sr.opusCaseId, srCaseFields(sr, now));
    // 4. Case started: the SR is now with the Opus AI agent.
    sr = { ...sr, status: "AI_REVIEW", submittedAt: now, updatedAt: now };
    await writeSR(sr, [
      act(sr, user.name, "Request submitted", "", now),
      { requestId: id, at: now, actorName: "Opus", actorType: "OPUS", action: `Opus case ${sr.opusCaseId} started`, comment: "" },
    ]);
  } catch (e) {
    if (!(e instanceof OpusCaseError)) throw e;
    console.error(`Opus case call for ${id} failed: ${e.message}`);
    if (e.kind === "config") throw new ApiError(500, "Opus workflow is not configured. Contact the administrator.", undefined, { requestId: id });
    if (e.kind === "case_not_found") {
      // Opus no longer knows this case: drop it, so the next submit initiates a new one.
      await writeSR({ ...sr, opusCaseId: "", updatedAt: nowIso() });
    }
    throw new ApiError(502, "We couldn't submit to Opus. Your request is saved as a draft; try again.", undefined, { requestId: id });
  }
  // Simulated mode: the AI review runs and Opus dispatches the HOD round-1 task (spec 02).
  await simulateHodTaskDispatch(id);
  return { requestId: id, status: "AI_REVIEW" as const, opusCaseId: sr.opusCaseId };
}

/* ------------------------------------------------------------------ */
/* H2 · HOD decision (call B)                                          */
/* ------------------------------------------------------------------ */

export async function hodDecision(user: DemoUser, srId: string, decision: "APPROVE" | "RETURN", comment: string) {
  const sr = await getSR(srId);
  if (!sr || sr.hodEmail !== user.email) throw new ApiError(404, "Request not found");
  if (sr.status !== "WITH_HOD") throw new ApiError(409, `${srId} is not waiting for your review`);
  if (decision !== "APPROVE" && decision !== "RETURN") throw new ApiError(422, "Unknown decision");
  comment = (comment ?? "").trim();
  if (decision === "RETURN" && !comment) throw new ApiError(422, "A comment is required when returning a request", { comment: "Tell the requester what to change" });
  if (sr.revisionRound === 0) return hodDecisionR1(user, sr, decision, comment);
  const now = nowIso();
  const taskId = sr.openTaskId;
  const next: ServiceRequest = { ...sr, openTaskId: "", openTaskType: "", updatedAt: now };
  let activity: Activity;
  if (decision === "APPROVE") {
    next.status = "SELECT_VENDORS";
    next.hodApprovedAt = now;
    activity = act(sr, user.name, `Approved by ${user.name}`, comment, now);
  } else if (sr.revisionRound >= 1) {
    next.status = "CANCELLED";
    Object.assign(next, { lastReturnComment: comment, lastReturnBy: user.name, lastReturnAt: now });
    activity = act(sr, user.name, `Returned again by ${user.name} · request cancelled`, comment, now);
  } else {
    next.status = "RETURNED";
    Object.assign(next, { lastReturnComment: comment, lastReturnBy: user.name, lastReturnAt: now });
    activity = act(sr, user.name, `Returned by ${user.name}`, comment, now);
  }
  await writeSR(next, [activity]);
  await callOpus("B", {
    opusTaskId: taskId, taskType: "HOD_SR_REVIEW", requestId: srId, revisionRound: sr.revisionRound, decision,
    comment, decidedBy: user.name, decidedByEmail: user.email, decidedAt: now,
  });
  return { requestId: srId, status: next.status };
}

/**
 * Round 1 (specs/02-spec-approveServiceRequestR1.md): complete the Opus off-platform task first,
 * so the SR only moves when Opus has accepted the decision.
 */
async function hodDecisionR1(user: DemoUser, sr: ServiceRequest, decision: "APPROVE" | "RETURN", comment: string) {
  const srId = sr.requestId;
  const task = await getOpusTask(srId);
  if (!task) throw new ApiError(409, `${srId} is not waiting for your review`);
  const now = nowIso();
  let hodResponse = "";
  try {
    hodResponse = await completeHodReviewR1(task, decision, comment);
  } catch (e) {
    throw callbackApiError(e, srId, "decision");
  }
  const next: ServiceRequest = { ...sr, openTaskId: "", openTaskType: "", updatedAt: now };
  let activity: Activity;
  if (decision === "APPROVE") {
    next.status = "SELECT_VENDORS";
    next.hodApprovedAt = now;
    activity = act(sr, user.name, `Approved by ${user.name}`, comment, now);
  } else {
    next.status = "RETURNED";
    Object.assign(next, { lastReturnComment: comment, lastReturnBy: user.name, lastReturnAt: now });
    activity = act(sr, user.name, `Returned by ${user.name}`, comment, now);
  }
  await writeSR(next, [activity], [opusTaskOps.del(srId)]);
  await simulateAfterHodReviewR1(srId, decision, hodResponse);
  return { requestId: srId, status: next.status };
}

/** Maps a failed off-platform task callback to the API error the screen shows (spec 02 5.3, spec 03 5.3). */
function callbackApiError(e: unknown, srId: string, what: "decision" | "revision"): unknown {
  if (!(e instanceof OpusCallbackError)) return e;
  console.error(`Opus task callback for ${srId} failed: ${e.message}`);
  if (e.kind === "gone") return new ApiError(409, `Opus is no longer waiting for this ${what}. Refresh the page.`);
  if (e.kind === "config") return new ApiError(500, `Opus task is not configured for this ${what}. Contact the administrator.`);
  return new ApiError(502, `We couldn't send your ${what} to Opus. Try again.`);
}

/* ------------------------------------------------------------------ */
/* R4 · Resubmit (call C)                                              */
/* ------------------------------------------------------------------ */

export const EDITABLE_ON_REVISE = ["hardwareType", "quantity", "requestedFor", "description", "deliveryAddress", "neededBy", "justification"] as const;

export async function resubmit(user: DemoUser, srId: string, input: Partial<RequestInput>) {
  const sr = await getSR(srId);
  if (!sr || sr.requesterEmail !== user.email) throw new ApiError(404, "Request not found");
  if (sr.status !== "RETURNED" || sr.revisionRound !== 0) throw new ApiError(409, `${srId} is not waiting for a revision`);
  // Spec 03: the revision completes Opus's off-platform task, so the task must be open.
  const task = await getOpusTask(srId);
  if (!task || task.taskType !== "REQUESTER_REVISION") throw new ApiError(409, `${srId} is not waiting for a revision`);
  const merged = { ...sr, ...pick(input, EDITABLE_ON_REVISE), hodEmail: sr.hodEmail } as unknown as RequestInput;
  const errors = validateRequest(merged);
  if (Object.keys(errors).length) throw new ApiError(422, "Check the highlighted fields", errors);
  const hw = (await getHardware()).find((h) => h.hardwareType === merged.hardwareType);
  if (!hw) throw new ApiError(422, "Check the highlighted fields", { hardwareType: "Choose a hardware type" });
  const now = nowIso();
  const quantity = Number(merged.quantity);
  const next: ServiceRequest = {
    ...sr,
    hardwareType: hw.hardwareType,
    placeholderUnitPrice: hw.placeholderUnitPrice,
    quantity,
    estimatedTotal: estimate(quantity, hw.placeholderUnitPrice),
    requestedFor: parseEmails(merged.requestedFor).join(", "),
    description: (merged.description ?? "").trim(),
    deliveryAddress: merged.deliveryAddress.trim(),
    neededBy: merged.neededBy,
    justification: merged.justification.trim(),
  };
  const fields = ["hardwareType", "quantity", "estimatedTotal", "requestedFor", "description", "deliveryAddress", "neededBy", "justification"] as const;
  const changed = fields.filter((f) => String(next[f]) !== String(sr[f]));
  const prev: Partial<ServiceRequest> = {};
  for (const f of fields) (prev as Record<string, unknown>)[f] = sr[f];
  prev.placeholderUnitPrice = sr.placeholderUnitPrice;
  Object.assign(next, {
    status: "WITH_HOD", revisionRound: 1, previousVersion: prev, changedFields: changed.join(", "),
    resubmittedAt: now, openTaskId: "", openTaskType: "", updatedAt: now,
  });
  const human = changed.map((c) => c.replace(/([A-Z])/g, " $1").toLowerCase()).join(", ");
  // Complete the Opus task first: the SR moves to round 2 only once Opus has accepted the revision.
  try {
    await completeRequesterRevisionR1(task, next, changed.join(", "), now);
  } catch (e) {
    throw callbackApiError(e, srId, "revision");
  }
  await writeSR(next, [act(sr, user.name, "Request resubmitted", `Round 2 of 2 · changed: ${human || "nothing"}`, now)], [opusTaskOps.del(srId)]);
  await simulateAfterRequesterRevisionR1(srId);
  return { requestId: srId, status: next.status };
}

function pick<T extends object>(o: T, keys: readonly string[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) if (k in o && (o as Record<string, unknown>)[k] !== undefined) (out as Record<string, unknown>)[k] = (o as Record<string, unknown>)[k];
  return out;
}

/* ------------------------------------------------------------------ */
/* P2 · Send RFQ (call D)                                              */
/* ------------------------------------------------------------------ */

export async function vendorsForRequest(sr: ServiceRequest) {
  const hw = (await getHardware()).find((h) => h.hardwareType === sr.hardwareType);
  if (!hw) return { category: "", vendors: [] as (Vendor & { priority: number })[] };
  const pri = await getVendorPriority(hw.category);
  const vendors = await getVendors();
  return {
    category: hw.category,
    vendors: pri
      .map((p) => ({ ...vendors.find((v) => v.vendorId === p.vendorId)!, priority: p.priority }))
      .filter((v) => v.vendorId && v.registered),
  };
}

export function defaultDeadline() {
  const day = addDaysYmd(todayMyt(), 3);
  return { quoteDeadline: `${day}T17:00:00+08:00`, reminderAt: `${addDaysYmd(day, -1)}T09:00:00+08:00` };
}

export function rfqEmail(sr: ServiceRequest, deadlineIso: string) {
  const subject = `[${sr.requestId}] RFQ – ${sr.hardwareType} × ${sr.quantity}`;
  const d = new Date(deadlineIso);
  const body = `Please quote by ${fmtDate(d)}, ${fmtDateTime(d).split(", ")[1]}, and include: unit price and currency, quote validity, stock available, delivery lead time, warranty and the full specification. Keep the subject line when you reply.`;
  return { subject, body };
}

export async function sendRfq(user: DemoUser, srId: string, vendorIds: string[], quoteDeadline: string) {
  const sr = await getSR(srId);
  if (!sr) throw new ApiError(404, "Request not found");
  if (sr.status !== "SELECT_VENDORS") throw new ApiError(409, `${srId} is not waiting for vendor selection`);
  const { vendors } = await vendorsForRequest(sr);
  const chosen = vendors.filter((v) => vendorIds.includes(v.vendorId));
  if (chosen.length === 0) throw new ApiError(422, "Choose at least one registered vendor");
  if (chosen.length !== vendorIds.length) throw new ApiError(422, "Only registered vendors for this category can receive an RFQ");
  const deadline = new Date(quoteDeadline);
  if (isNaN(deadline.getTime()) || deadline.getTime() <= Date.now()) throw new ApiError(422, "The quote deadline must be in the future", { quoteDeadline: "Choose a future date and time" });
  const deadlineIso = nowIsoFrom(deadline);
  const reminder = new Date(deadline.getTime() - 24 * 3600_000);
  const reminderIso = `${nowIsoFrom(reminder).slice(0, 10)}T09:00:00+08:00`;
  const existing = await getRfqId(srId);
  const n = existing ? Number(existing.split("-").pop()) + 1 : 1;
  const rfqId = `RFQ-${srId.slice(3)}-${n}`;
  const { subject, body } = rfqEmail(sr, deadlineIso);
  const now = nowIso();
  const vRecords: RfqVendor[] = chosen.map((v) => rfqVendorFrom(rfqId, v));
  const extra = [
    ...rfqOps.rfq({ rfqId, requestId: srId, quoteDeadline: deadlineIso, reminderAt: reminderIso, sentAt: "", closedAt: "", closeReason: "", emailSubject: subject, emailBody: body, selectedBy: user.name, scoredAt: "" }),
    ...vRecords.map(rfqOps.vendor),
  ];
  const next: ServiceRequest = { ...sr, status: "WAITING_FOR_QUOTES", openTaskId: "", openTaskType: "", updatedAt: now };
  await writeSR(next, [act(sr, user.name, "Vendors selected", `${chosen.length} registered vendor${chosen.length === 1 ? "" : "s"} · quote deadline ${fmtDateTime(deadlineIso)}`, now)], extra);
  await callOpus("D", {
    opusTaskId: sr.openTaskId, taskType: "VENDOR_SELECTION", requestId: srId, rfqId,
    vendorIds: chosen.map((v) => v.vendorId).join(", "), vendorNames: chosen.map((v) => v.vendorName).join(", "),
    vendorEmails: chosen.map((v) => v.vendorEmail).join(", "), hardwareType: sr.hardwareType, quantity: sr.quantity,
    neededBy: sr.neededBy, description: sr.description, quoteDeadline: deadlineIso, reminderAt: reminderIso,
    emailSubject: subject, emailBody: body, selectedBy: user.name, selectedAt: now,
  });
  return { requestId: srId, rfqId, status: "WAITING_FOR_QUOTES" };
}

const nowIsoFrom = (d: Date) => toMytIso(d);

/* ------------------------------------------------------------------ */
/* P3 · Close RFQ now (call E)                                         */
/* ------------------------------------------------------------------ */

export async function closeRfq(user: DemoUser, srId: string) {
  const sr = await getSR(srId);
  if (!sr) throw new ApiError(404, "Request not found");
  if (sr.status !== "WAITING_FOR_QUOTES") throw new ApiError(409, `The RFQ for ${srId} is not open`);
  const b = await getRfqBundle(srId);
  if (!b) throw new ApiError(404, "RFQ not found");
  const now = nowIso();
  await writeSR({ ...sr, status: "SCORING", updatedAt: now }, [act(sr, user.name, `RFQ closed by ${user.name}`, "Scoring started", now)],
    rfqOps.rfq({ ...b.rfq, closedAt: now, closeReason: "MANUAL" }));
  await callOpus("E", { action: "CLOSE_RFQ", requestId: srId, rfqId: b.rfq.rfqId, closedBy: user.name, closedAt: now });
  return { requestId: srId, status: "SCORING" };
}

/* ------------------------------------------------------------------ */
/* P4 · Confirm vendor (call F)                                        */
/* ------------------------------------------------------------------ */

export async function confirmVendor(user: DemoUser, srId: string, optionId: string, reason: string, reasonOther: string) {
  const sr = await getSR(srId);
  if (!sr) throw new ApiError(404, "Request not found");
  if (sr.status !== "SCORES_READY") throw new ApiError(409, `${srId} is not waiting for a vendor choice`);
  const b = await getRfqBundle(srId);
  const opt = b?.options.find((o) => o.optionId === optionId);
  if (!opt) throw new ApiError(422, "Choose one quoted option", { optionId: "Pick an option" });
  if (!(CHOICE_REASONS as readonly string[]).includes(reason)) throw new ApiError(422, "A reason is required", { reason: "Choose a reason" });
  reasonOther = (reasonOther ?? "").trim();
  if (reason === "Other" && !reasonOther) throw new ApiError(422, "Describe the reason", { reasonOther: "Describe the reason" });
  const now = nowIso();
  const reasonText = reason === "Other" ? reasonOther : reason;
  await writeSR({ ...sr, status: "PO_DRAFTING", openTaskId: "", openTaskType: "", updatedAt: now },
    [act(sr, user.name, `Vendor chosen · ${opt.vendorName}`, `Reason: ${reasonText}`, now)],
    [choiceOp({ requestId: srId, optionId, reason, reasonOther: reason === "Other" ? reasonOther : "", chosenBy: user.name, chosenAt: now })]);
  await callOpus("F", {
    opusTaskId: sr.openTaskId, taskType: "VENDOR_CHOICE", requestId: srId, optionId, vendorId: opt.vendorId,
    vendorName: opt.vendorName, model: opt.model, unitPrice: opt.unitPrice, quantity: sr.quantity,
    total: Math.round(opt.unitPrice * sr.quantity * 100) / 100, choiceReason: reason,
    choiceReasonOther: reason === "Other" ? reasonOther : "", chosenBy: user.name, chosenAt: now,
  });
  return { requestId: srId, status: "PO_DRAFTING" };
}

/* ------------------------------------------------------------------ */
/* P5 · PO reviews (calls G and I)                                     */
/* ------------------------------------------------------------------ */

export const ITP_PO_FIELDS = [
  "poType", "companyCode", "purchasingGroup", "vendorId", "plant", "costCentre", "materialCode", "quantity",
  "unitPrice", "itemDetails", "deliveryAddress", "neededBy",
] as const;

async function applyItpEdits(po: PurchaseOrder, edits: Partial<PurchaseOrder>) {
  const next: PurchaseOrder = { ...po };
  const changed: string[] = [];
  for (const f of ITP_PO_FIELDS) {
    if (edits[f] === undefined) continue;
    const v = f === "quantity" || f === "unitPrice" ? Number(edits[f]) : String(edits[f]).trim();
    if (String(v) !== String(po[f])) {
      (next as unknown as Record<string, unknown>)[f] = v;
      changed.push(f);
    }
  }
  if (!Number.isInteger(next.quantity) || next.quantity < 1) throw new ApiError(422, "Quantity must be a whole number of 1 or more", { quantity: "Whole number, 1 or more" });
  if (!(next.unitPrice > 0)) throw new ApiError(422, "Unit price must be more than 0", { unitPrice: "More than 0" });
  if (changed.includes("vendorId")) {
    const v = (await getVendors()).find((x) => x.vendorId === next.vendorId && x.registered);
    if (!v) throw new ApiError(422, "Choose a registered vendor", { vendorId: "Registered vendors only" });
    next.vendorName = v.vendorName;
    next.vendorEmail = v.vendorEmail;
  }
  next.accountAssignment = accountAssignmentFor(next.unitPrice);
  if (next.accountAssignment !== po.accountAssignment) changed.push("accountAssignment");
  Object.assign(next, poTotals(next.quantity, next.unitPrice));
  next.editedFields = changed.join(", ");
  return next;
}

function poPayload(po: PurchaseOrder) {
  return {
    poType: po.poType, companyCode: po.companyCode, purchasingGroup: po.purchasingGroup, vendorId: po.vendorId,
    vendorName: po.vendorName, plant: po.plant, accountAssignment: po.accountAssignment, costCentre: po.costCentre,
    materialCode: po.materialCode, quantity: po.quantity, unitPrice: po.unitPrice, itemDetails: po.itemDetails,
    deliveryAddress: po.deliveryAddress, neededBy: po.neededBy, subtotal: po.subtotal, sst: po.sst, total: po.total,
    editedFields: po.editedFields,
  };
}

export async function poReview(user: DemoUser, poId: string, decision: "APPROVE" | "SEND_TO_HOD" | "CANCEL", comment: string, edits: Partial<PurchaseOrder>) {
  const po = await getPO(poId);
  if (!po) throw new ApiError(404, "PO not found");
  const sr = await getSR(po.requestId);
  if (!sr) throw new ApiError(404, "Request not found");
  const first = sr.status === "PO_FIRST_REVIEW";
  const second = sr.status === "PO_SECOND_REVIEW";
  if (!first && !second) throw new ApiError(409, `${poId} is not waiting for your review`);
  if (first && decision === "CANCEL") throw new ApiError(422, "The first review can't reject or cancel a PO. Approve it or send it to the HOD.");
  if (second && decision === "SEND_TO_HOD") throw new ApiError(422, "In the second review you can approve or cancel the PO.");
  comment = (comment ?? "").trim();
  if (decision === "SEND_TO_HOD" && !comment) throw new ApiError(422, "A comment to the HOD is required", { comment: "Tell the HOD what to revise" });
  if (decision === "SEND_TO_HOD" && neededByInvalid(edits.neededBy)) throw new ApiError(422, "Check the needed-by date", { neededBy: "Choose a date later than today" });

  const now = nowIso();
  const taskId = sr.openTaskId;
  const taskType = first ? "PO_FIRST_REVIEW" : "PO_SECOND_REVIEW";
  let next = decision === "CANCEL" ? { ...po } : await applyItpEdits(po, edits);
  let srNext: ServiceRequest;
  let activity: Activity;

  if (decision === "APPROVE") {
    next = { ...next, status: "APPROVED", approvedBy: user.name, approvedAt: now };
    srNext = { ...sr, status: "COMPLETED", openTaskId: "", openTaskType: "", updatedAt: now };
    activity = act(sr, user.name, `PO approved by ${user.name} · ${poId}`, next.editedFields ? `Edited: ${humanFields(next.editedFields)}` : "", now);
  } else if (decision === "SEND_TO_HOD") {
    next = {
      ...next, status: "WITH_HOD", itpComment: comment, itpCommentBy: user.name, itpCommentAt: now,
      beforeHod: { deliveryAddress: next.deliveryAddress, neededBy: next.neededBy, justification: next.justification },
    };
    srNext = { ...sr, status: "PO_WITH_HOD", openTaskId: "", openTaskType: "", updatedAt: now };
    activity = act(sr, user.name, `PO sent to ${sr.hodName} for revision`, comment, now);
  } else {
    next = { ...next, status: "CANCELLED", cancelComment: comment };
    srNext = { ...sr, status: "CANCELLED", openTaskId: "", openTaskType: "", updatedAt: now };
    activity = act(sr, user.name, `PO cancelled by ${user.name} · ${poId}`, comment, now);
  }
  if (decision === "APPROVE") {
    const path = await storePoPdf(next).catch(() => "");
    if (path) next.pdfPath = path;
  }
  await writeSR(srNext, [activity], poOps(next));
  await callOpus(first ? "G" : "I", {
    opusTaskId: taskId, taskType, requestId: sr.requestId, poId, decision, comment,
    ...(decision === "CANCEL" ? {} : poPayload(next)),
    decidedBy: user.name, decidedAt: now,
  });
  return { requestId: sr.requestId, poId, status: srNext.status };
}

function neededByInvalid(v: unknown) {
  return typeof v === "string" && v !== "" && v <= todayMyt();
}

function humanFields(s: string) {
  return s.split(",").map((x) => x.trim().replace(/([A-Z])/g, " $1").toLowerCase()).join(", ");
}

/* ------------------------------------------------------------------ */
/* H3 · HOD revises PO (call H)                                        */
/* ------------------------------------------------------------------ */

export async function hodPoRevision(user: DemoUser, poId: string, input: { deliveryAddress: string; neededBy: string; justification: string; comment: string }) {
  const po = await getPO(poId);
  if (!po) throw new ApiError(404, "PO not found");
  const sr = await getSR(po.requestId);
  if (!sr || sr.hodEmail !== user.email) throw new ApiError(404, "PO not found");
  if (sr.status !== "PO_WITH_HOD") throw new ApiError(409, `${poId} is not waiting for your revision`);
  const errors: Record<string, string> = {};
  const deliveryAddress = (input.deliveryAddress ?? "").trim();
  const justification = (input.justification ?? "").trim();
  const neededBy = input.neededBy ?? "";
  if (!deliveryAddress) errors.deliveryAddress = "Delivery address is required";
  if (!neededBy) errors.neededBy = "Needed by is required";
  else if (neededBy <= todayMyt()) errors.neededBy = "Choose a date later than today";
  if (!justification) errors.justification = "Justification is required";
  if (Object.keys(errors).length) throw new ApiError(422, "Check the highlighted fields", errors);
  const changed: string[] = [];
  if (deliveryAddress !== po.deliveryAddress) changed.push("deliveryAddress");
  if (neededBy !== po.neededBy) changed.push("neededBy");
  if (justification !== po.justification) changed.push("justification");
  const now = nowIso();
  const comment = (input.comment ?? "").trim();
  // HOD may change only these three fields (business rule 10).
  const next: PurchaseOrder = {
    ...po, deliveryAddress, neededBy, justification, status: "SECOND_REVIEW",
    beforeHod: { deliveryAddress: po.deliveryAddress, neededBy: po.neededBy, justification: po.justification },
    hodComment: comment, hodRevisedAt: now, hodChangedFields: changed.join(", "),
  };
  await writeSR({ ...sr, status: "PO_SECOND_REVIEW", openTaskId: "", openTaskType: "", updatedAt: now },
    [act(sr, user.name, `PO revised by ${user.name}`, [comment, changed.length ? `Changed: ${humanFields(changed.join(","))}` : "No field changes"].filter(Boolean).join(" · "), now)],
    poOps(next));
  await callOpus("H", {
    opusTaskId: sr.openTaskId, taskType: "PO_HOD_REVISION", requestId: sr.requestId, poId, deliveryAddress, neededBy,
    justification, comment, changedFields: changed.join(", "), revisedBy: user.name, revisedAt: now,
  });
  return { requestId: sr.requestId, poId, status: "PO_SECOND_REVIEW" };
}
