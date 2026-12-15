import "server-only";
/**
 * Opus off-platform tasks (specs/02-spec-approveServiceRequestR1.md).
 * - handleTaskDispatch: Opus → portal, POST /api/opus/tasks (also fed by the simulator).
 * - completeHodReviewR1: portal → Opus, the task's callback with the "Response JSON" output.
 * Off-platform task docs: https://developer.opus.com/tasks/off-platform-task
 */
import type { Activity, AiDecision, OpusTask, ServiceRequest } from "../types";
import { getOpusTask, getSR, opusTaskOps, writeSR } from "../repo";
import { completeOffPlatformTask, opusHost, opusMode } from "./client";
import { EventError, handleOpusEvent } from "./events";
import { simulateCall, simulatedAiResult } from "./simulator";
import { srCaseFields } from "./fields";
import { nowIso } from "../format";

/** HOD node "Approve Procurement Request" inputs: the AI review node's Output JSON, and the Case ID. */
export const TASK_INPUT_SR_JSON = "workflow_input_iv334dzo7";
export const TASK_INPUT_CASE_ID = "workflow_input_e1ljcv6up";
/** The HOD node's output "Response JSON" (json_string) the portal fills: the SR JSON + the HOD decision. */
export const TASK_OUTPUT = "workflow_output_smtuumcbw";

/**
 * Which off-platform task a dispatch is for: the taskType query parameter of the webhook URL
 * (POST /api/opus/tasks?taskType=WITH_HOD_R1). Opus does not say it in the body.
 */
export const DISPATCH_TASK_TYPES = ["WITH_HOD_R1"] as const;
export type DispatchTaskType = (typeof DISPATCH_TASK_TYPES)[number];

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

function readDispatch(body: unknown): Dispatch {
  const bad = () => new EventError("Not an Opus off-platform task dispatch");
  if (!isObj(body) || !isObj(body.inputs) || !isObj(body.callback)) throw bad();
  const executionId = str(body.execution_id).trim();
  const cb = body.callback;
  const callback = { url: str(cb.url).trim(), token: str(cb.token), tokenHeader: str(cb.token_header).trim() };
  if (!executionId || !callback.url || !callback.token || !callback.tokenHeader) throw bad();
  const inputs = body.inputs;
  const valueOf = (k: string) => (isObj(inputs[k]) ? (inputs[k] as Record<string, unknown>).value : undefined);
  // The SR JSON is the HOD node's first input; fall back to any input holding a requestId.
  let parsed = parseJsonValue(valueOf(TASK_INPUT_SR_JSON));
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
    caseId: String(valueOf(TASK_INPUT_CASE_ID) ?? "").trim(),
    declaresOutput: TASK_OUTPUT in schema,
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
 * Applies one off-platform task dispatch of the given taskType. Today only WITH_HOD_R1, the HOD
 * round-1 review (spec 02, 3.4); the SR state is still checked as a guard against stale calls.
 * Nothing is written unless every check passes. Status change, task record and activity go in one transaction.
 */
export async function handleTaskDispatch(taskType: DispatchTaskType, body: unknown): Promise<DispatchResult> {
  if (taskType !== "WITH_HOD_R1") throw new EventError(`Unknown taskType "${taskType}"`, 422);
  const d = readDispatch(body);
  if (!d.declaresOutput) throw new EventError(`The task must declare the output "${TASK_OUTPUT}"`, 422);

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
  if (sr.status !== "AI_REVIEW" || sr.revisionRound !== 0 || round !== 0) {
    throw new EventError(`${requestId} is not waiting for HOD approval round 1`, 409);
  }

  const at = nowIso();
  const aiReviewStatus = d.sr.aiReviewStatus === true || d.sr.aiReviewStatus === "true";
  const aiDecision = aiDecisionOf(d.sr.aiDecision);
  const aiComment = String(d.sr.aiComment ?? "").trim();
  const next: ServiceRequest = {
    ...sr, status: "WITH_HOD", revisionRound: 0, openTaskId: d.executionId, openTaskType: "HOD_SR_REVIEW",
    taskCreatedAt: at, aiReviewStatus, aiDecision, aiComment, aiReviewedAt: at, updatedAt: at,
  };
  const task: OpusTask = {
    requestId, executionId: d.executionId, taskType: "HOD_SR_REVIEW", revisionRound: 0,
    callbackUrl: d.callback.url, callbackToken: d.callback.token, callbackTokenHeader: d.callback.tokenHeader,
    srInput: d.srRaw, receivedAt: at,
  };
  const verdict = !aiReviewStatus ? "Did not complete" : aiDecision === "PASSED" ? "Passed" : aiDecision === "RETURN" ? "Suggests return" : "No suggestion";
  const acts: Activity[] = [
    { requestId, at, actorName: "AI agent", actorType: "AI_AGENT", action: "AI agent check complete", comment: aiComment ? `${verdict} · ${aiComment}` : verdict },
    { requestId, at, actorName: "Opus", actorType: "OPUS", action: `Sent to ${sr.hodName} for review`, comment: "Round 1 of 2" },
  ];
  await writeSR(next, acts, [opusTaskOps.set(task)]);
  return { ok: true, requestId, status: next.status, duplicate: false };
}

/**
 * Completes the HOD round-1 task: Response JSON = the SR JSON exactly as Opus sent it, plus
 * hodReviewStatus (read by the workflow's router) and commentToRequestorR1 (spec 02, 6.2).
 * Throws OpusCallbackError if Opus does not accept it.
 */
export async function completeHodReviewR1(task: OpusTask, decision: "APPROVE" | "RETURN", comment: string) {
  const received = parseJsonValue(task.srInput)?.obj ?? {};
  const added = {
    hodReviewStatus: decision === "APPROVE",
    commentToRequestorR1: comment,
  };
  const out: Record<string, unknown> = { ...received };
  for (const k of Object.keys(added)) delete out[k];
  Object.assign(out, added);
  await completeOffPlatformTask(
    "B", "Complete task HOD_SR_REVIEW (round 1)",
    { url: task.callbackUrl, token: task.callbackToken, tokenHeader: task.callbackTokenHeader },
    { [TASK_OUTPUT]: JSON.stringify(out) },
  );
}

/* ------------------------------------------------------------------ */
/* Simulated Opus                                                      */
/* ------------------------------------------------------------------ */

/** Simulated mode only: the HOD round-1 dispatch Opus sends once the AI review node has run. */
export async function simulateHodTaskDispatch(requestId: string): Promise<string[]> {
  if (opusMode() === "live") return [];
  const sr = await getSR(requestId);
  if (!sr || sr.status !== "AI_REVIEW") return [];
  const ai = await simulatedAiResult(sr);
  const executionId = `sim-exec-${requestId.replace(/\D/g, "")}-${Math.random().toString(16).slice(2, 6)}`;
  await handleTaskDispatch("WITH_HOD_R1", {
    execution_id: executionId,
    workflow_id: process.env.OPUS_SR_WORKFLOW_ID ?? "",
    workflow_name: "IT Procurement Workflow (simulated)",
    inputs: {
      [TASK_INPUT_SR_JSON]: { type: "json_string", display_name: "Output JSON", variable_name: TASK_INPUT_SR_JSON, value: JSON.stringify({ ...srCaseFields(sr), ...ai }) },
      [TASK_INPUT_CASE_ID]: { type: "str", display_name: "Case ID", variable_name: TASK_INPUT_CASE_ID, value: sr.opusCaseId },
    },
    callback: { url: `sim://callback/${executionId}`, token: Math.random().toString(36).slice(2), token_header: "X-Opus-Callback-Token" },
    expected_output_schema: { [TASK_OUTPUT]: { type: "json_string", display_name: "Response JSON", variable_name: TASK_OUTPUT, is_nullable: false } },
  });
  return ["HOD_SR_REVIEW task dispatched"];
}

/** Simulated mode only: what the workflow does after the HOD round-1 decision (next task). */
export async function simulateAfterHodReviewR1(requestId: string, decision: "APPROVE" | "RETURN") {
  if (opusMode() === "live") return;
  const events = await simulateCall("B", { requestId, decision, revisionRound: 0 });
  for (const e of events) await handleOpusEvent(e);
}
