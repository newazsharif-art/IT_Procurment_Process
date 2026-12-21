import "server-only";
/**
 * Opus off-platform tasks.
 * - handleTaskDispatch: Opus → portal, POST /api/opus/tasks?taskType=… (also fed by the simulator).
 * - completeHodReview / completeRequesterRevisionR1: portal → Opus, the task's callback with its
 *   "Response JSON" output.
 * Specs: 02-spec-approveServiceRequestR1 (WITH_HOD_R1), 03-spec-reviseServiceRequestR1 (RETURNED_R1),
 * 04-spec-approveServiceRequestR2 (WITH_HOD_R2), 05-spec-selectVendorsForRfq (SELECT_VENDORS),
 * 06-spec-selectVendorForPurchaseOrder (SCORES_READY), 07-spec-approvePurchaseOrder (PO_FIRST_REVIEW),
 * 08-spec-revisePurchaseOrder (PO_WITH_HOD), 09-spec-approvePurchaseOrderR2 (PO_SECOND_REVIEW).
 * Off-platform task docs: https://developer.opus.com/tasks/off-platform-task
 */
import type { Activity, AiDecision, OpusTask, PurchaseOrder, QuoteOption, ServiceRequest, TaskType } from "../types";
import {
  getChoice, getCompanies, getHardware, getOpusTask, getPeople, getPO, getPOForSR, getRfqBundle, getSR, getVendors, opusTaskOps, poOps, rfqOps, writeSR,
} from "../repo";
import type { WriteOp } from "../store/kv";
import { completeOffPlatformTask, opusHost, opusMode } from "./client";
import { EventError, handleOpusEvent } from "./events";
import { simulateCall, simulatedAiResult, simulatedDraftPo, simulatedScoredOptions } from "./simulator";
import { approvedSrJson, poRevisedJson, poSentToHodJson, srCaseFields } from "./fields";
import { nowIso } from "../format";
import { rfqEmailHtml } from "../html";
import { accountAssignmentFor, poTotals } from "../rules";

/**
 * Which off-platform task a dispatch is for: the taskType query parameter of the webhook URL
 * (POST /api/opus/tasks?taskType=WITH_HOD_R1). Opus does not say it in the body.
 */
export const DISPATCH_TASK_TYPES = ["WITH_HOD_R1", "RETURNED_R1", "WITH_HOD_R2", "SELECT_VENDORS", "SCORES_READY", "PO_FIRST_REVIEW", "PO_WITH_HOD", "PO_SECOND_REVIEW"] as const;
export type DispatchTaskType = (typeof DISPATCH_TASK_TYPES)[number];

/**
 * Per off-platform task: the Opus node's input keys (SR JSON, Case ID), the output the portal fills
 * ("Response JSON", json_string), the portal's task type while it is open, and the SR's revisionRound
 * at that step (WITH_HOD_R1 and WITH_HOD_R2 share HOD_SR_REVIEW; the round tells them apart).
 * revisionRound -1: any round (the stored task takes the SR's).
 */
export const TASKS: Record<DispatchTaskType, { node: string; srInput: string; caseInput: string; output: string; taskType: TaskType; revisionRound: number }> = {
  // spec 02: "Approve Procurement Request Round 1"
  WITH_HOD_R1: {
    node: "Approve Procurement Request Round 1", srInput: "workflow_input_iv334dzo7",
    caseInput: "workflow_input_e1ljcv6up", output: "workflow_output_smtuumcbw", taskType: "HOD_SR_REVIEW", revisionRound: 0,
  },
  // spec 03: "Procurement Request Input Revision" (node rebuilt in v663, new keys)
  RETURNED_R1: {
    node: "Procurement Request Input Revision", srInput: "workflow_input_6zpsbvuwa",
    caseInput: "workflow_input_vq23cnzhg", output: "workflow_output_vh2sl0zm6", taskType: "REQUESTER_REVISION", revisionRound: 0,
  },
  // spec 04: "Approve Procurement Request - Round 2"
  WITH_HOD_R2: {
    node: "Approve Procurement Request - Round 2", srInput: "workflow_input_oia910jgk",
    caseInput: "workflow_input_yix1gsbl2", output: "workflow_output_13g3m8h3q", taskType: "HOD_SR_REVIEW", revisionRound: 1,
  },
  // spec 05: "Select Vendors For RFQ", after the HOD approves in either round
  SELECT_VENDORS: {
    node: "Select Vendors For RFQ", srInput: "workflow_input_701sr6g1c",
    caseInput: "workflow_input_hlzx9efo2", output: "workflow_output_4yrcn1ys3", taskType: "VENDOR_SELECTION", revisionRound: -1,
  },
  // spec 06: "Select Vendor for Purchase Order", after the AI agent scores the quotations
  SCORES_READY: {
    node: "Select Vendor for Purchase Order", srInput: "workflow_input_dt0nprme7",
    caseInput: "workflow_input_8k70zq1v0", output: "workflow_output_knuuy8ufm", taskType: "VENDOR_CHOICE", revisionRound: -1,
  },
  // spec 07: "Approve Purchase Order", IT Procurement's first review of the drafted PO
  PO_FIRST_REVIEW: {
    node: "Approve Purchase Order", srInput: "workflow_input_h0a3zmbmx",
    caseInput: "workflow_input_ki614z5pq", output: "workflow_output_rownq3vj2", taskType: "PO_FIRST_REVIEW", revisionRound: -1,
  },
  // spec 08: "Purchase Order Revision", the HOD revises the PO IT Procurement sent back
  PO_WITH_HOD: {
    node: "Purchase Order Revision", srInput: "workflow_input_2i37gd1ee",
    caseInput: "workflow_input_livu6lcii", output: "workflow_output_nj1t6dsu5", taskType: "PO_HOD_REVISION", revisionRound: -1,
  },
  // spec 09: "Approve Purchase Order - Round 2", IT Procurement's second review after the HOD's revision
  PO_SECOND_REVIEW: {
    node: "Approve Purchase Order - Round 2", srInput: "workflow_input_6e3o96o49",
    caseInput: "workflow_input_0qtp672qu", output: "workflow_output_hbgcefghl", taskType: "PO_SECOND_REVIEW", revisionRound: -1,
  },
};

/** The task config for a stored task, from its task type and round. */
const taskConfigFor = (t: OpusTask) =>
  t.taskType === "VENDOR_SELECTION" ? TASKS.SELECT_VENDORS
    : t.taskType === "VENDOR_CHOICE" ? TASKS.SCORES_READY
    : t.taskType === "PO_FIRST_REVIEW" ? TASKS.PO_FIRST_REVIEW
    : t.taskType === "PO_HOD_REVISION" ? TASKS.PO_WITH_HOD
    : t.taskType === "PO_SECOND_REVIEW" ? TASKS.PO_SECOND_REVIEW
    : t.taskType === "REQUESTER_REVISION" ? TASKS.RETURNED_R1 : t.revisionRound >= 1 ? TASKS.WITH_HOD_R2 : TASKS.WITH_HOD_R1;

/** Whether the stored task is the HOD review for the SR's current round (spec 02 5.1, spec 04 5.1). */
export const isHodTaskFor = (t: OpusTask | null, sr: ServiceRequest) =>
  !!t && t.taskType === "HOD_SR_REVIEW" && t.revisionRound === sr.revisionRound;

/** Whether the stored task is the vendor-selection task (spec 05 5.1). */
export const isVendorTask = (t: OpusTask | null) => !!t && t.taskType === "VENDOR_SELECTION";

/** Whether the stored task is the vendor-choice task (spec 06 5.1). */
export const isChoiceTask = (t: OpusTask | null) => !!t && t.taskType === "VENDOR_CHOICE";

/** Whether the stored task is the PO first-review task (spec 07 5.1). */
export const isPoReviewTask = (t: OpusTask | null) => !!t && t.taskType === "PO_FIRST_REVIEW";

/** Whether the stored task is the HOD's PO revision task (spec 08 5.1). */
export const isPoRevisionTask = (t: OpusTask | null) => !!t && t.taskType === "PO_HOD_REVISION";

/** Whether the stored task is the PO second-review task (spec 09 5.1). */
export const isPoSecondReviewTask = (t: OpusTask | null) => !!t && t.taskType === "PO_SECOND_REVIEW";

/** The RFQ email Opus drafted (emailDraft in the task's input), "" if none. Server-side only. */
export function opusEmailDraft(t: OpusTask): string {
  const v = parseJsonValue(t.srInput)?.obj.emailDraft;
  return typeof v === "string" ? v.trim() : "";
}

export function dispatchTaskType(v: string | null): DispatchTaskType {
  if (!v) throw new EventError("taskType query parameter is required");
  if (!DISPATCH_TASK_TYPES.includes(v as DispatchTaskType)) throw new EventError(`Unknown taskType "${v}"`, 422);
  return v as DispatchTaskType;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** A json_string value: may arrive as a string (possibly in code fences) or already as an object. */
function parseJsonValue(v: unknown): { obj: Record<string, unknown>; raw: string } | null {
  if (isObj(v)) return { obj: v, raw: JSON.stringify(v) };
  if (typeof v !== "string") return null;
  const raw = v.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const obj = JSON.parse(raw) as unknown;
    return isObj(obj) ? { obj, raw } : null;
  } catch {
    return null;
  }
}

interface Dispatch {
  executionId: string;
  callback: { url: string; token: string; tokenHeader: string };
  sr: Record<string, unknown>;
  srRaw: string;
  caseId: string;
  declaresOutput: boolean;
}

function readDispatch(type: DispatchTaskType, body: unknown): Dispatch {
  const cfg = TASKS[type];
  const bad = () => new EventError("Not an Opus off-platform task dispatch");
  if (!isObj(body) || !isObj(body.inputs) || !isObj(body.callback)) throw bad();
  const executionId = str(body.execution_id).trim();
  const cb = body.callback;
  const callback = { url: str(cb.url).trim(), token: str(cb.token), tokenHeader: str(cb.token_header).trim() };
  if (!executionId || !callback.url || !callback.token || !callback.tokenHeader) throw bad();
  const inputs = body.inputs;
  const valueOf = (k: string) => (isObj(inputs[k]) ? (inputs[k] as Record<string, unknown>).value : undefined);
  // The SR JSON is the node's SR input; fall back to any input holding a requestId.
  let parsed = parseJsonValue(valueOf(cfg.srInput));
  if (!parsed?.obj.requestId) {
    parsed = null;
    for (const k of Object.keys(inputs)) {
      const p = parseJsonValue(valueOf(k));
      if (p?.obj.requestId) { parsed = p; break; }
    }
  }
  if (!parsed) throw bad();
  const schema = isObj(body.expected_output_schema) ? body.expected_output_schema : {};
  return {
    executionId, callback, sr: parsed.obj, srRaw: parsed.raw,
    caseId: String(valueOf(cfg.caseInput) ?? "").trim(),
    declaresOutput: cfg.output in schema,
  };
}

function aiDecisionOf(v: unknown): AiDecision {
  const d = String(v ?? "").trim().toUpperCase();
  return d === "PASSED" || d === "RETURN" ? d : "";
}

export interface DispatchResult {
  ok: true;
  requestId: string;
  status: ServiceRequest["status"];
  duplicate: boolean;
}

/**
 * Applies one off-platform task dispatch of the given taskType (spec 02 3.4, spec 03 3.3). The SR
 * state is still checked as a guard against stale calls. Nothing is written unless every check passes;
 * the SR, the task record and the activity go in one transaction.
 */
export async function handleTaskDispatch(taskType: DispatchTaskType, body: unknown): Promise<DispatchResult> {
  const cfg = TASKS[taskType];
  if (!cfg) throw new EventError(`Unknown taskType "${taskType}"`, 422);
  const d = readDispatch(taskType, body);
  if (!d.declaresOutput) throw new EventError(`The task must declare the output "${cfg.output}"`, 422);

  let url: URL;
  try { url = new URL(d.callback.url); } catch { throw new EventError("Callback URL is not an Opus URL", 422); }
  const simulatedCallback = url.protocol === "sim:";
  if (simulatedCallback ? opusMode() === "live" : url.protocol !== "https:" || url.host !== opusHost()) {
    throw new EventError("Callback URL is not an Opus URL", 422);
  }

  const requestId = String(d.sr.requestId);
  const sr = await getSR(requestId);
  if (!sr) throw new EventError(`Unknown requestId ${requestId}`, 404);

  const open = await getOpusTask(requestId);
  if (open?.executionId === d.executionId || sr.openTaskId === d.executionId) {
    return { ok: true, requestId, status: sr.status, duplicate: true };
  }
  if (!d.caseId) throw new EventError("Case ID input is missing");
  if (sr.opusCaseId && d.caseId !== sr.opusCaseId) throw new EventError(`Case ID does not match ${requestId}`, 409);
  const round = Number(d.sr.revisionRound ?? 0);
  const at = nowIso();
  const task: OpusTask = {
    requestId, executionId: d.executionId, taskType: cfg.taskType, revisionRound: cfg.revisionRound < 0 ? sr.revisionRound : cfg.revisionRound,
    callbackUrl: d.callback.url, callbackToken: d.callback.token, callbackTokenHeader: d.callback.tokenHeader,
    srInput: d.srRaw, receivedAt: at,
  };

  let next: ServiceRequest;
  let acts: Activity[];
  const extra: WriteOp[] = [];
  if (taskType === "PO_SECOND_REVIEW") {
    // PO_SECOND_REVIEW (spec 09): the HOD sent the revision; IT Procurement approves or cancels the PO.
    if (sr.status !== "PO_SECOND_REVIEW") throw new EventError(`${requestId} is not waiting for the PO second review`, 409);
    await checkPoRevised(d.sr, sr);
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    next = { ...sr, openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts = [{ requestId, at, actorName: "Opus", actorType: "OPUS", action: "PO sent to IT Procurement for second review", comment: "" }];
  } else if (taskType === "PO_WITH_HOD") {
    // PO_WITH_HOD (spec 08): IT Procurement sent the PO to the HOD in the first review; the HOD revises it.
    if (sr.status !== "PO_WITH_HOD") throw new EventError(`${requestId} is not waiting for a PO revision`, 409);
    await checkPoSentToHod(d.sr, sr);
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    next = { ...sr, openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts = [{ requestId, at, actorName: "Opus", actorType: "OPUS", action: `Sent to ${sr.hodName} to revise the PO`, comment: "" }];
  } else if (taskType === "PO_FIRST_REVIEW") {
    // PO_FIRST_REVIEW (spec 07): the AI agent drafted the PO; IT Procurement reviews it.
    if (sr.status !== "PO_DRAFTING") throw new EventError(`${requestId} is not waiting for a PO draft`, 409);
    const po = await readDraftedPo(d.sr, sr, at);
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    extra.push(...poOps(po));
    next = { ...sr, status: "PO_FIRST_REVIEW", openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts = [
      { requestId, at, actorName: "AI agent", actorType: "AI_AGENT", action: `PO drafted · ${po.poId}`, comment: "" },
      { requestId, at, actorName: "Opus", actorType: "OPUS", action: "PO sent to IT Procurement for first review", comment: "" },
    ];
  } else if (taskType === "SCORES_READY") {
    // SCORES_READY (spec 06): the AI agent scored the quotations; IT Procurement chooses the option.
    if (sr.status !== "SCORING" && sr.status !== "WAITING_FOR_QUOTES") {
      throw new EventError(`${requestId} is not waiting for quotation scores`, 409);
    }
    const b = await getRfqBundle(requestId);
    const rfqId = String(d.sr.rfqId ?? "").trim();
    if (!b || rfqId !== b.rfq.rfqId) throw new EventError(`${rfqId || "The RFQ"} is not the open RFQ for ${requestId}`, 409);
    const options = readScoredOptions(d.sr.options, rfqId, new Set(b.vendors.map((v) => v.vendorId)));
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    const scoredAt = isNaN(Date.parse(String(d.sr.scoredAt ?? ""))) ? at : String(d.sr.scoredAt);
    const rfq = { ...b.rfq, scoredAt };
    acts = [];
    if (!rfq.closedAt) {
      // Opus closed the RFQ itself (deadline or all replied) and sent no RFQ_CLOSED event.
      const received = b.vendors.filter((v) => v.status === "RECEIVED").length;
      const all = received === b.vendors.length;
      Object.assign(rfq, { closedAt: at, closeReason: all ? "ALL_REPLIED" : "DEADLINE" });
      acts.push({
        requestId, at, actorName: "Opus", actorType: "OPUS", action: `RFQ closed · ${all ? "all vendors replied" : "quote deadline passed"}`,
        comment: `${received} of ${b.vendors.length} vendors replied`,
      });
    }
    extra.push({ op: "del", key: `rfq:${rfqId}:options` }, ...options.map(rfqOps.option), ...rfqOps.rfq(rfq));
    next = { ...sr, status: "SCORES_READY", openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts.push(
      { requestId, at, actorName: "AI agent", actorType: "AI_AGENT", action: `Quotations scored · ${options.length} option${options.length === 1 ? "" : "s"}`, comment: "", internal: true },
      { requestId, at, actorName: "Opus", actorType: "OPUS", action: "Sent to IT Procurement to choose the vendor", comment: "" },
    );
  } else if (taskType === "WITH_HOD_R1") {
    if (sr.status !== "AI_REVIEW" || sr.revisionRound !== 0 || round !== 0) {
      throw new EventError(`${requestId} is not waiting for HOD approval round 1`, 409);
    }
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    const aiReviewStatus = d.sr.aiReviewStatus === true || d.sr.aiReviewStatus === "true";
    const aiDecision = aiDecisionOf(d.sr.aiDecision);
    const aiComment = String(d.sr.aiComment ?? "").trim();
    next = {
      ...sr, status: "WITH_HOD", revisionRound: 0, openTaskId: d.executionId, openTaskType: cfg.taskType,
      taskCreatedAt: at, aiReviewStatus, aiDecision, aiComment, aiReviewedAt: at, updatedAt: at,
    };
    const verdict = !aiReviewStatus ? "Did not complete" : aiDecision === "PASSED" ? "Passed" : aiDecision === "RETURN" ? "Suggests return" : "No suggestion";
    acts = [
      { requestId, at, actorName: "AI agent", actorType: "AI_AGENT", action: "AI agent check complete", comment: aiComment ? `${verdict} · ${aiComment}` : verdict },
      { requestId, at, actorName: "Opus", actorType: "OPUS", action: `Sent to ${sr.hodName} for review`, comment: "Round 1 of 2" },
    ];
  } else if (taskType === "WITH_HOD_R2") {
    // WITH_HOD_R2 (spec 04): the requester resubmitted; the SR is already WITH_HOD round 2. The AI
    // fields in the JSON are the round-1 ones and are not read again.
    if (sr.status !== "WITH_HOD" || sr.revisionRound !== 1 || round !== 1) {
      throw new EventError(`${requestId} is not waiting for HOD approval round 2`, 409);
    }
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    next = { ...sr, openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts = [{ requestId, at, actorName: "Opus", actorType: "OPUS", action: `Sent to ${sr.hodName} for review`, comment: "Round 2 of 2 · final" }];
  } else if (taskType === "SELECT_VENDORS") {
    // SELECT_VENDORS (spec 05): the HOD approved (either round) and the Email RFQ Generator drafted the
    // email. A missing draft does not block: IT Procurement writes it on P2.
    if (sr.status !== "RFQ_DRAFTING" || round !== sr.revisionRound) {
      throw new EventError(`${requestId} is not waiting for vendor selection`, 409);
    }
    const approved = sr.revisionRound >= 1 ? d.sr.hodReviewStatusR2 : d.sr.hodReviewStatus;
    if (!(approved === true || approved === "true")) throw new EventError(`${requestId} was not approved by the HOD`, 409);
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    const category = String(d.sr.category ?? "").trim();
    if (category) {
      const own = (await getHardware()).find((h) => h.hardwareType === sr.hardwareType)?.category;
      if (own && own !== category) console.warn(`${requestId}: Opus category "${category}" differs from the portal's "${own}"; using the portal's`);
    }
    const draft = typeof d.sr.emailDraft === "string" ? d.sr.emailDraft.trim() : "";
    next = { ...sr, status: "SELECT_VENDORS", openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts = [
      draft
        ? { requestId, at, actorName: "AI agent", actorType: "AI_AGENT", action: "RFQ email drafted", comment: "", internal: true }
        : { requestId, at, actorName: "AI agent", actorType: "AI_AGENT", action: "RFQ email not drafted", comment: String(d.sr.emailError ?? "").trim(), internal: true },
      { requestId, at, actorName: "Opus", actorType: "OPUS", action: "Sent to IT Procurement to select vendors", comment: "" },
    ];
  } else {
    // RETURNED_R1 (spec 03): the HOD returned the SR in round 1; the requester revises it.
    const hod = d.sr.hodReviewStatus;
    if (!(hod === false || hod === "false")) throw new EventError(`${requestId} was not returned by the HOD`, 409);
    if (sr.status !== "RETURNED" || sr.revisionRound !== 0 || round !== 0) {
      throw new EventError(`${requestId} is not waiting for a revision`, 409);
    }
    if (open) throw new EventError(`${requestId} already has an open Opus task`, 409);
    next = { ...sr, openTaskId: d.executionId, openTaskType: cfg.taskType, taskCreatedAt: at, updatedAt: at };
    acts = [{ requestId, at, actorName: "Opus", actorType: "OPUS", action: `Sent back to ${sr.requesterName} to revise`, comment: "Round 2 of 2 is the last round" }];
  }
  await writeSR(next, acts, [...extra, opusTaskOps.set(task)]);
  return { ok: true, requestId, status: next.status, duplicate: false };
}

const numOf = (v: unknown) => Number(v ?? 0) || 0;

/** flags: a comma-separated string; an array of strings or of { label } objects is joined (spec 06 3.3). */
function flagsOf(v: unknown): string {
  if (Array.isArray(v)) {
    return v.map((f) => (isObj(f) ? str(f.label) || str(f.code) : String(f ?? ""))).map((x) => x.trim()).filter(Boolean).join(", ");
  }
  return typeof v === "string" ? v.trim() : "";
}

/** The scored options of a SCORES_READY dispatch, checked and mapped to QuoteOption (spec 06 3.3, 3.4). */
function readScoredOptions(v: unknown, rfqId: string, rfqVendors: Set<string>): QuoteOption[] {
  if (!Array.isArray(v) || v.length === 0) throw new EventError("No scored options", 422);
  const seen = new Set<string>();
  return v.map((raw, i) => {
    const o = isObj(raw) ? raw : {};
    const optionId = String(o.optionId ?? "").trim();
    if (!optionId || seen.has(optionId)) throw new EventError("Every option needs a unique optionId", 422);
    seen.add(optionId);
    const optRfq = String(o.rfqId ?? "").trim();
    if (optRfq && optRfq !== rfqId) throw new EventError(`Option ${optionId} is for another RFQ`, 422);
    const vendorId = String(o.vendorId ?? "").trim();
    if (!rfqVendors.has(vendorId)) throw new EventError(`Option ${optionId}: vendor ${vendorId || "(none)"} was not sent this RFQ`, 422);
    return {
      optionId, rfqId, vendorId, vendorName: str(o.vendorName), optionNumber: numOf(o.optionNumber) || i + 1,
      optionLabel: str(o.optionLabel), model: str(o.model), specification: str(o.specification), unitPrice: numOf(o.unitPrice),
      currency: str(o.currency) || "MYR", vsPlaceholderPercent: numOf(o.vsPlaceholderPercent), leadTimeDays: numOf(o.leadTimeDays),
      warrantyYears: numOf(o.warrantyYears), validUntil: str(o.validUntil), stock: numOf(o.stock), quotationRef: str(o.quotationRef),
      attachmentName: str(o.attachmentName), score: numOf(o.score), scorePrice: numOf(o.scorePrice), scoreLeadTime: numOf(o.scoreLeadTime),
      scoreSpecFit: numOf(o.scoreSpecFit), scoreWarranty: numOf(o.scoreWarranty), scoreVendorPriority: numOf(o.scoreVendorPriority),
      scoreTerms: numOf(o.scoreTerms), flags: flagsOf(o.flags),
    };
  });
}

/**
 * The drafted PO of a PO_FIRST_REVIEW dispatch, checked and mapped to PurchaseOrder (spec 07 3.3, 3.4).
 * Totals are the portal's; review fields start empty whatever arrives.
 */
async function readDraftedPo(input: Record<string, unknown>, sr: ServiceRequest, at: string): Promise<PurchaseOrder> {
  const p = input.purchaseOrder;
  if (!isObj(p)) throw new EventError("No purchase order", 422);
  const s = (k: string) => (p[k] === undefined || p[k] === null ? "" : String(p[k]).trim());
  const poId = s("poId");
  if (!poId) throw new EventError("poId is required", 422);
  const poRequest = s("requestId");
  if (poRequest && poRequest !== sr.requestId) throw new EventError("The purchase order is for another request", 422);
  const vendorId = s("vendorId");
  const choice = await getChoice(sr.requestId);
  const chosen = choice ? (await getRfqBundle(sr.requestId))?.options.find((o) => o.optionId === choice.optionId) : undefined;
  if (!chosen || vendorId !== chosen.vendorId) throw new EventError(`PO vendor ${vendorId || "(none)"} is not the chosen vendor`, 422);
  const quantity = Number(p.quantity ?? NaN);
  const unitPrice = Number(p.unitPrice ?? NaN);
  if (!Number.isInteger(quantity) || quantity < 1 || !(unitPrice > 0)) throw new EventError("Check the PO quantity and unit price", 422);
  const existing = await getPO(poId);
  if (existing && existing.requestId !== sr.requestId) throw new EventError(`${poId} belongs to another request`, 409);

  const totals = poTotals(quantity, unitPrice);
  for (const k of ["subtotal", "sst", "total"] as const) {
    if (s(k) !== "" && Math.abs(Number(p[k]) - totals[k]) > 0.01) {
      console.warn(`${sr.requestId}: Opus PO ${k} ${s(k)} differs from the portal's ${totals[k]}; using the portal's`);
    }
  }
  const vendor = (await getVendors()).find((v) => v.vendorId === vendorId);
  const acct = s("accountAssignment");
  // Company code and cost centre come from the portal's records, not the AI agent's draft: the company
  // table (by the request's company) and the request. Opus's values are used only when those are missing.
  const companyCode = (await getCompanies()).find((c) => c.companyName === sr.companyName)?.companyCode || s("companyCode");
  const costCentre = sr.costCentre || s("costCentre");
  if (s("companyCode") && s("companyCode") !== companyCode) console.warn(`${sr.requestId}: Opus PO companyCode ${s("companyCode")} differs from the portal's ${companyCode}; using the portal's`);
  if (s("costCentre") && s("costCentre") !== costCentre) console.warn(`${sr.requestId}: Opus PO costCentre ${s("costCentre")} differs from the request's ${costCentre}; using the request's`);
  const aiChecks = Array.isArray(p.aiChecks) ? p.aiChecks.map((c) => String(c ?? "").trim()).filter(Boolean).join("\n") : s("aiChecks");
  return {
    poId, requestId: sr.requestId, status: "FIRST_REVIEW", poType: s("poType"), companyCode,
    purchasingGroup: s("purchasingGroup"), vendorId, vendorName: s("vendorName") || vendor?.vendorName || chosen.vendorName,
    vendorEmail: s("vendorEmail") || vendor?.vendorEmail || "", plant: s("plant"),
    accountAssignment: acct === "ASSET" || acct === "COST_CENTRE" ? acct : accountAssignmentFor(unitPrice),
    costCentre, materialCode: s("materialCode"), quantity, unitPrice, itemDetails: s("itemDetails"),
    deliveryAddress: s("deliveryAddress") || sr.deliveryAddress, neededBy: s("neededBy") || sr.neededBy,
    justification: s("justification") || sr.justification, ...totals, quotationRef: s("quotationRef"),
    quotationValidUntil: s("quotationValidUntil"), attachmentName: s("attachmentName"), aiChecks,
    draftedAt: isNaN(Date.parse(s("draftedAt"))) ? at : s("draftedAt"),
    approvedBy: "", approvedAt: "", pdfPath: "", itpComment: "", itpCommentBy: "", itpCommentAt: "", hodComment: "",
    hodRevisedAt: "", hodChangedFields: "", beforeHod: null, cancelComment: "", editedFields: "",
  };
}

/**
 * Checks the input of a PO_WITH_HOD dispatch: the first review's Response JSON for the SR's PO, with
 * decision SEND_TO_HOD (spec 08 3.3, 3.4). The portal keeps its own stored PO; differences in the
 * fields the HOD may change are only logged.
 */
async function checkPoSentToHod(input: Record<string, unknown>, sr: ServiceRequest): Promise<void> {
  const review = input.review;
  if (!isObj(review) || String(review.decision ?? "").trim().toUpperCase() !== "SEND_TO_HOD") {
    throw new EventError(`${sr.requestId} was not sent to the HOD for revision`, 409);
  }
  await checkInputPo(input, sr, "WITH_HOD", (poId) => `${poId} is not with the HOD`);
}

/**
 * Checks the input of a PO_SECOND_REVIEW dispatch: the HOD revision's Response JSON for the SR's PO,
 * with decision SUBMIT_REVISION (spec 09 3.3, 3.4). As for the revision, the stored PO stays the
 * source of truth.
 */
async function checkPoRevised(input: Record<string, unknown>, sr: ServiceRequest): Promise<void> {
  const revision = input.revision;
  if (!isObj(revision) || String(revision.decision ?? "").trim().toUpperCase() !== "SUBMIT_REVISION") {
    throw new EventError(`${sr.requestId} was not revised by the HOD`, 409);
  }
  await checkInputPo(input, sr, "SECOND_REVIEW", (poId) => `${poId} is not waiting for the second review`);
}

/** The purchaseOrder of a PO task input must be the SR's stored PO, in the given status. */
async function checkInputPo(input: Record<string, unknown>, sr: ServiceRequest, status: PurchaseOrder["status"], wrongStatus: (poId: string) => string): Promise<void> {
  const p = input.purchaseOrder;
  if (!isObj(p)) throw new EventError("No purchase order", 422);
  const poId = String(p.poId ?? "").trim();
  if (!poId) throw new EventError("poId is required", 422);
  const poRequest = String(p.requestId ?? "").trim();
  if (poRequest && poRequest !== sr.requestId) throw new EventError("The purchase order is for another request", 422);
  const po = await getPOForSR(sr.requestId);
  if (!po || po.poId !== poId) throw new EventError(`${poId} is not the PO of ${sr.requestId}`, 409);
  if (po.status !== status) throw new EventError(wrongStatus(poId), 409);
  for (const k of ["deliveryAddress", "neededBy", "justification"] as const) {
    if (p[k] !== undefined && p[k] !== null && String(p[k]).trim() !== po[k].trim()) {
      console.warn(`${sr.requestId}: Opus PO ${k} differs from the portal's ${poId}; using the portal's`);
    }
  }
}

/**
 * Completes a HOD review task: Response JSON = the SR JSON exactly as Opus sent it, plus the round's
 * decision key (read by the workflow's router) and comment. Round 1: hodReviewStatus,
 * commentToRequestorR1 (spec 02, 6.2). Round 2: hodReviewStatusR2, commentToRequestorR2, round-1
 * keys left unchanged (spec 04, 6). Throws OpusCallbackError if Opus does not accept it.
 */
export async function completeHodReview(task: OpusTask, decision: "APPROVE" | "RETURN", comment: string): Promise<string> {
  const received = parseJsonValue(task.srInput)?.obj ?? {};
  const r2 = task.revisionRound >= 1;
  const added = r2
    ? { hodReviewStatusR2: decision === "APPROVE", commentToRequestorR2: comment }
    : { hodReviewStatus: decision === "APPROVE", commentToRequestorR1: comment };
  const out: Record<string, unknown> = { ...received };
  for (const k of Object.keys(added)) delete out[k];
  Object.assign(out, added);
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "B", `Complete task HOD_SR_REVIEW (round ${r2 ? 2 : 1})`,
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

export interface SelectedVendor { vendorId: string; vendorName: string; vendorEmail: string }

/**
 * Completes the vendor-selection task: Response JSON = the SR JSON exactly as Opus sent it, with
 * emailDraft set to the email IT Procurement sent (in place; added if missing) and a vendors array
 * appended (spec 05, 6). Not flat: vendors is an array of objects inside the json_string.
 * Throws OpusCallbackError if Opus does not accept it.
 */
export async function completeVendorSelection(task: OpusTask, vendors: SelectedVendor[], emailDraft: string): Promise<string> {
  const out: Record<string, unknown> = { ...(parseJsonValue(task.srInput)?.obj ?? {}) };
  delete out.vendors;
  out.emailDraft = emailDraft;
  out.vendors = vendors.map((v) => ({ vendorId: v.vendorId, vendorName: v.vendorName, vendorEmail: v.vendorEmail }));
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "D", "Complete task VENDOR_SELECTION",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

/**
 * Completes the vendor-choice task: Response JSON = the input JSON exactly as Opus sent it, with
 * options removed and selectedOption appended: the chosen option exactly as received (spec 06, 6).
 * Not flat: selectedOption is an object inside the json_string. Throws OpusCallbackError if Opus does
 * not accept it.
 */
export async function completeVendorChoice(task: OpusTask, optionId: string): Promise<string> {
  const out: Record<string, unknown> = { ...(parseJsonValue(task.srInput)?.obj ?? {}) };
  const options = Array.isArray(out.options) ? out.options : [];
  const selected = options.find((o) => isObj(o) && String(o.optionId ?? "").trim() === optionId);
  if (!selected) throw new Error(`Option ${optionId} is not in the vendor-choice task's input`);
  delete out.options;
  delete out.selectedOption;
  out.selectedOption = selected;
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "F", "Complete task VENDOR_CHOICE",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

/** The review object of the PO first-review Response JSON (spec 07, 6.1). */
export interface PoReviewOutput {
  round: "FIRST";
  decision: "APPROVE" | "SEND_TO_HOD";
  comment: string;
  reviewedBy: { name: string; email: string; role: "IT Procurement" };
  reviewedAt: string;
  editedFields: { field: string; before: unknown; after: unknown }[];
}

/**
 * Completes the PO first-review task: Response JSON = the input JSON exactly as Opus sent it, with
 * review inserted after requestId and the keys in poChanges set in place on purchaseOrder (spec 07, 6).
 * Not flat: review and purchaseOrder are objects inside the json_string. Throws OpusCallbackError if
 * Opus does not accept it.
 */
export async function completePoReview(task: OpusTask, review: PoReviewOutput, poChanges: Partial<PurchaseOrder>): Promise<string> {
  const received = parseJsonValue(task.srInput)?.obj ?? {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(received)) {
    if (k === "review") continue;
    out[k] = v;
    if (k === "requestId") out.review = review;
  }
  if (!("review" in out)) out.review = review;
  out.purchaseOrder = { ...(isObj(received.purchaseOrder) ? received.purchaseOrder : {}), ...poChanges };
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "G", "Complete task PO_FIRST_REVIEW",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

/** The revision object of the PO revision Response JSON (spec 08, 6.1). */
export interface PoRevisionOutput {
  round: "HOD_REVISION";
  decision: "SUBMIT_REVISION";
  comment: string;
  revisedBy: { name: string; email: string; role: "HOD" };
  revisedAt: string;
  editedFields: { field: string; before: unknown; after: unknown }[];
}

/**
 * Completes the HOD's PO revision task: Response JSON = the input JSON exactly as Opus sent it, with
 * revision inserted after review (after requestId if there is no review) and the keys in poChanges set
 * in place on purchaseOrder (spec 08, 6). Not flat: revision and purchaseOrder are objects inside the
 * json_string. Throws OpusCallbackError if Opus does not accept it.
 */
export async function completePoRevision(task: OpusTask, revision: PoRevisionOutput, poChanges: Partial<PurchaseOrder>): Promise<string> {
  const received = parseJsonValue(task.srInput)?.obj ?? {};
  const after = "review" in received ? "review" : "requestId";
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(received)) {
    if (k === "revision") continue;
    out[k] = v;
    if (k === after) out.revision = revision;
  }
  if (!("revision" in out)) out.revision = revision;
  out.purchaseOrder = { ...(isObj(received.purchaseOrder) ? received.purchaseOrder : {}), ...poChanges };
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "H", "Complete task PO_HOD_REVISION",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

/** The secondReview object of the PO second-review Response JSON (spec 09, 6.1). */
export interface PoSecondReviewOutput {
  round: "SECOND";
  decision: "APPROVE" | "CANCEL";
  comment: string;
  reviewedBy: { name: string; email: string; role: "IT Procurement" };
  reviewedAt: string;
  editedFields: { field: string; before: unknown; after: unknown }[];
}

/**
 * Completes the PO second-review task: Response JSON = the input JSON exactly as Opus sent it, with
 * secondReview inserted after revision (after review, or requestId, if there is none) and the keys in
 * poChanges set in place on purchaseOrder (spec 09, 6). Not flat: secondReview and purchaseOrder are
 * objects inside the json_string. Throws OpusCallbackError if Opus does not accept it.
 */
export async function completePoSecondReview(task: OpusTask, secondReview: PoSecondReviewOutput, poChanges: Partial<PurchaseOrder>): Promise<string> {
  const received = parseJsonValue(task.srInput)?.obj ?? {};
  const after = "revision" in received ? "revision" : "review" in received ? "review" : "requestId";
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(received)) {
    if (k === "secondReview") continue;
    out[k] = v;
    if (k === after) out.secondReview = secondReview;
  }
  if (!("secondReview" in out)) out.secondReview = secondReview;
  out.purchaseOrder = { ...(isObj(received.purchaseOrder) ? received.purchaseOrder : {}), ...poChanges };
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "I", "Complete task PO_SECOND_REVIEW",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

/** The fields the requester may revise, sent in full in the revision's Response JSON (spec 03, 6). */
const REVISED_FIELDS = [
  "hardwareType", "placeholderUnitPrice", "quantity", "estimatedTotal", "requestedFor", "description",
  "deliveryAddress", "neededBy", "justification",
] as const;

/**
 * Completes the requester-revision task: Response JSON = the JSON Opus sent (HOD round-1 keys kept),
 * with the revised fields, status RESUBMITTED, revisionRound 1, changedFields and resubmittedAt
 * (spec 03, 6). Existing keys keep their position; new keys are appended.
 * Throws OpusCallbackError if Opus does not accept it.
 */
export async function completeRequesterRevisionR1(task: OpusTask, revised: ServiceRequest, changedFields: string, at: string): Promise<string> {
  const out: Record<string, unknown> = { ...(parseJsonValue(task.srInput)?.obj ?? {}) };
  for (const f of REVISED_FIELDS) out[f] = revised[f];
  Object.assign(out, { status: "RESUBMITTED", revisionRound: 1, changedFields, resubmittedAt: at });
  const response = JSON.stringify(out);
  await completeOffPlatformTask(
    "C", "Complete task REQUESTER_REVISION (round 1)",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [taskConfigFor(task).output]: response },
  );
  return response;
}

/* ------------------------------------------------------------------ */
/* Simulated Opus                                                      */
/* ------------------------------------------------------------------ */

/** A simulated dispatch envelope for one of the off-platform tasks. */
function simDispatch(type: DispatchTaskType, requestId: string, srJson: string, caseId: string) {
  const cfg = TASKS[type];
  const executionId = `sim-exec-${requestId.replace(/\D/g, "")}-${Math.random().toString(16).slice(2, 6)}`;
  return {
    execution_id: executionId,
    workflow_id: process.env.OPUS_SR_WORKFLOW_ID ?? "",
    workflow_name: "IT Procurement Workflow (simulated)",
    inputs: {
      [cfg.srInput]: { type: "json_string", display_name: "Output JSON", variable_name: cfg.srInput, value: srJson },
      [cfg.caseInput]: { type: "str", display_name: "Case ID", variable_name: cfg.caseInput, value: caseId },
    },
    callback: { url: `sim://callback/${executionId}`, token: Math.random().toString(36).slice(2), token_header: "X-Opus-Callback-Token" },
    expected_output_schema: { [cfg.output]: { type: "json_string", display_name: "Response JSON", variable_name: cfg.output, is_nullable: false } },
  };
}

/** Simulated mode only: the HOD round-1 dispatch Opus sends once the AI review node has run. */
export async function simulateHodTaskDispatch(requestId: string): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "AI_REVIEW") return [];
  const ai = await simulatedAiResult(sr);
  await handleTaskDispatch("WITH_HOD_R1", simDispatch("WITH_HOD_R1", requestId, JSON.stringify({ ...srCaseFields(sr), ...ai }), sr.opusCaseId));
  return ["HOD_SR_REVIEW task dispatched"];
}

/**
 * Simulated mode only: the Email RFQ Generator appends emailDraft (the portal's standard draft) and
 * category to the approving round's Response JSON, then Opus dispatches the vendor-selection task
 * (spec 05). Without a Response JSON (e.g. a seeded SR), it is rebuilt from the SR.
 */
export async function simulateVendorTaskDispatch(requestId: string, hodResponse = ""): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "RFQ_DRAFTING") return [];
  const base = parseJsonValue(hodResponse)?.obj ?? approvedSrJson(sr);
  const category = (await getHardware()).find((h) => h.hardwareType === sr.hardwareType)?.category ?? "";
  const json = JSON.stringify({ ...base, emailDraft: rfqEmailHtml(sr), category });
  await handleTaskDispatch("SELECT_VENDORS", simDispatch("SELECT_VENDORS", requestId, json, sr.opusCaseId));
  return ["VENDOR_SELECTION task dispatched"];
}

/** Simulated mode only: after the vendor-selection callback, Opus emails the RFQ (RFQ_SENT). */
export async function simulateAfterVendorSelection(payload: Record<string, string | number>) {
  if (opusMode() === "live") return;
  const events = await simulateCall("D", payload);
  for (const e of events) await handleOpusEvent(e);
}

/**
 * Simulated mode only: "Assess Vendor Quotations" scores the replies and Opus dispatches the
 * vendor-choice task (spec 06). Runs once the RFQ is closed (SR in SCORING).
 */
export async function simulateScoringTaskDispatch(requestId: string): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "SCORING" || (await getOpusTask(requestId))) return [];
  const scored = await simulatedScoredOptions(sr);
  if (!scored || scored.options.length === 0) return [];
  const json = JSON.stringify({ requestId, rfqId: scored.rfqId, scoredAt: nowIso(), options: scored.options });
  await handleTaskDispatch("SCORES_READY", simDispatch("SCORES_READY", requestId, json, sr.opusCaseId));
  return ["VENDOR_CHOICE task dispatched"];
}

/**
 * Simulated mode only: "Create Purchase Order" drafts the PO and Opus dispatches the first-review task
 * with it (spec 07). Runs once the vendor is chosen (SR in PO_DRAFTING).
 */
export async function simulatePoReviewTaskDispatch(requestId: string): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "PO_DRAFTING" || (await getOpusTask(requestId))) return [];
  const po = await simulatedDraftPo(sr);
  if (!po) return [];
  const json = JSON.stringify({ requestId, purchaseOrder: { ...po, status: "FIRST_REVIEW" } });
  await handleTaskDispatch("PO_FIRST_REVIEW", simDispatch("PO_FIRST_REVIEW", requestId, json, sr.opusCaseId));
  return ["PO_FIRST_REVIEW task dispatched"];
}

/** Simulated mode only: after the vendor-choice callback, Opus drafts the PO and dispatches its first review. */
export async function simulateAfterVendorChoice(requestId: string) {
  await simulatePoReviewTaskDispatch(requestId);
}

/**
 * Simulated mode only: what the workflow does after the PO first review (spec 07 7, spec 08 7).
 * Approve → the case ends; Send to HOD → "Purchase Order Revision" is dispatched with the first
 * review's Response JSON.
 */
export async function simulateAfterPoReview(requestId: string, decision: "APPROVE" | "SEND_TO_HOD", reviewResponse: string) {
  if (opusMode() === "live") return;
  if (decision === "SEND_TO_HOD") {
    await simulatePoRevisionTaskDispatch(requestId, reviewResponse);
    return;
  }
  const events = await simulateCall("G", { requestId, decision });
  for (const e of events) await handleOpusEvent(e);
}

/**
 * Simulated mode only: Opus dispatches the HOD's PO revision task (spec 08) once the PO is sent to the
 * HOD (SR in PO_WITH_HOD with no task). Its input is the first review's Response JSON; without one
 * (e.g. an SR moved there by an old event) it is rebuilt from the stored PO.
 */
export async function simulatePoRevisionTaskDispatch(requestId: string, reviewResponse = ""): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "PO_WITH_HOD" || (await getOpusTask(requestId))) return [];
  let input = parseJsonValue(reviewResponse)?.obj;
  if (!input) {
    const po = await getPOForSR(requestId);
    if (!po) return [];
    const reviewer = (await getPeople()).find((p) => p.name === po.itpCommentBy);
    input = poSentToHodJson(po, reviewer?.email ?? "");
  }
  await handleTaskDispatch("PO_WITH_HOD", simDispatch("PO_WITH_HOD", requestId, JSON.stringify(input), sr.opusCaseId));
  return ["PO_HOD_REVISION task dispatched"];
}

/**
 * Simulated mode only: what the workflow does after the HOD's PO revision (spec 08 7, spec 09 7):
 * "Approve Purchase Order - Round 2" is dispatched with the revision's Response JSON.
 */
export async function simulateAfterPoRevision(requestId: string, revisionResponse: string) {
  await simulatePoSecondReviewTaskDispatch(requestId, revisionResponse);
}

/**
 * Simulated mode only: Opus dispatches the PO second-review task (spec 09) once the HOD has sent the
 * revision (SR in PO_SECOND_REVIEW with no task). Its input is the revision's Response JSON; without
 * one (e.g. an SR moved there by an old event) it is rebuilt from the stored PO.
 */
export async function simulatePoSecondReviewTaskDispatch(requestId: string, revisionResponse = ""): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "PO_SECOND_REVIEW" || (await getOpusTask(requestId))) return [];
  let input = parseJsonValue(revisionResponse)?.obj;
  if (!input) {
    const po = await getPOForSR(requestId);
    if (!po) return [];
    const reviewer = (await getPeople()).find((p) => p.name === po.itpCommentBy);
    input = poRevisedJson(po, reviewer?.email ?? "", { name: sr.hodName, email: sr.hodEmail });
  }
  await handleTaskDispatch("PO_SECOND_REVIEW", simDispatch("PO_SECOND_REVIEW", requestId, JSON.stringify(input), sr.opusCaseId));
  return ["PO_SECOND_REVIEW task dispatched"];
}

/** Simulated mode only: after the PO second-review callback, the case ends (spec 09 7). */
export async function simulateAfterPoSecondReview(requestId: string, decision: "APPROVE" | "CANCEL") {
  if (opusMode() === "live") return;
  const events = await simulateCall("I", { requestId, decision });
  for (const e of events) await handleOpusEvent(e);
}

/**
 * Simulated mode only: what the workflow does after a HOD decision. Approve → the Email RFQ Generator,
 * then the vendor-selection off-platform task (spec 05). Round-1 return → the requester-revision off-platform task (spec 03), whose input is
 * the HOD's Response JSON. Round-2 return → CASE_ENDED (cancelled); the SR is already CANCELLED.
 */
export async function simulateAfterHodReview(requestId: string, revisionRound: number, decision: "APPROVE" | "RETURN", hodResponse: string) {
  if (opusMode() === "live") return;
  if (decision === "APPROVE") {
    await simulateVendorTaskDispatch(requestId, hodResponse);
    return;
  }
  if (revisionRound === 0) {
    const sr = await getSR(requestId);
    if (sr) await handleTaskDispatch("RETURNED_R1", simDispatch("RETURNED_R1", requestId, hodResponse, sr.opusCaseId));
    return;
  }
  const events = await simulateCall("B", { requestId, decision, revisionRound });
  for (const e of events) await handleOpusEvent(e);
}

/**
 * Simulated mode only: after the resubmit, Opus dispatches the HOD round-2 off-platform task
 * (spec 04), whose input is the requester revision's Response JSON.
 */
export async function simulateAfterRequesterRevisionR1(requestId: string, revisionResponse: string) {
  if (opusMode() === "live") return;
  const sr = await getSR(requestId);
  if (sr) await handleTaskDispatch("WITH_HOD_R2", simDispatch("WITH_HOD_R2", requestId, revisionResponse, sr.opusCaseId));
}
