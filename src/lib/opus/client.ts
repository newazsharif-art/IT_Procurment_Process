import "server-only";
/**
 * The one module that talks to Opus (calls A–I, section 10.2).
 * - Call A (new SR) is two calls on the Opus case API: A1 initiate case, A2 execute case
 *   (specs/01-spec-newSR.md).
 * - Live mode (OPUS_BASE_URL set): POST the flat JSON to Opus.
 * - Simulated mode (no OPUS_BASE_URL): record the payload and immediately apply the events
 *   Opus would send back, through the same handler as POST /api/opus/events.
 */
import { recordOutbound } from "../repo";
import { handleOpusEvent } from "./events";
import { simulateAction, simulateCall, type SimAction } from "./simulator";
import { nowIso } from "../format";

export type CallId = "A1" | "A2" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I";
export type FlatPayload = Record<string, string | number | boolean>;

export const CALL_NAMES: Record<CallId, string> = {
  A1: "Initiate case",
  A2: "Execute case",
  B: "Complete task HOD_SR_REVIEW",
  C: "Complete task REQUESTER_REVISION",
  D: "Complete task VENDOR_SELECTION",
  E: "Close RFQ and start scoring",
  F: "Complete task VENDOR_CHOICE",
  G: "Complete task PO_FIRST_REVIEW",
  H: "Complete task PO_HOD_REVISION",
  I: "Complete task PO_SECOND_REVIEW",
};

export function opusMode(): "live" | "simulated" {
  return process.env.OPUS_BASE_URL ? "live" : "simulated";
}

/** Flat JSON only: no nested objects, empty optional values sent as "". */
function flatten(p: Record<string, unknown>): FlatPayload {
  const out: FlatPayload = {};
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null) out[k] = "";
    else if (Array.isArray(v)) out[k] = v.join(", ");
    else if (typeof v === "object") throw new Error(`Opus payload field "${k}" must not be nested`);
    else out[k] = v as string | number | boolean;
  }
  return out;
}

const opusBase = () => process.env.OPUS_BASE_URL!.replace(/\/$/, "");

/** Headers for calls B–I (placeholder endpoints on OPUS_BASE_URL). The Case API sends only x-service-key. */
function opusHeaders(): Record<string, string> {
  const key = process.env.OPUS_API_KEY ?? "";
  return { "content-type": "application/json", authorization: `Bearer ${key}`, "x-api-key": key };
}

function liveUrl(call: CallId, p: FlatPayload): string {
  const base = opusBase();
  // Exact Opus URLs are to be confirmed with the Opus team (spec 12.5).
  if (call === "E") return `${base}/rfq/close`;
  return `${base}/tasks/${encodeURIComponent(String(p.opusTaskId))}/complete`;
}

export async function callOpus(call: CallId, payload: Record<string, unknown>): Promise<{ simulated: boolean; events: number }> {
  const flat = flatten(payload);
  if (opusMode() === "live") {
    const res = await fetch(liveUrl(call, flat), {
      method: "POST",
      headers: opusHeaders(),
      body: JSON.stringify(flat),
      cache: "no-store",
    });
    await recordOutbound({ call, name: CALL_NAMES[call], at: nowIso(), simulated: false, payload: flat, result: `HTTP ${res.status}` });
    if (!res.ok) throw new Error(`Opus call ${call} failed with HTTP ${res.status}`);
    return { simulated: false, events: 0 };
  }

  const events = await simulateCall(call, flat);
  await recordOutbound({
    call, name: CALL_NAMES[call], at: nowIso(), simulated: true, payload: flat,
    result: `Simulated Opus: ${events.map((e) => e.eventType + (e.taskType ? `(${e.taskType})` : "")).join(", ") || "no events"}`,
  });
  for (const e of events) await handleOpusEvent(e);
  return { simulated: true, events: events.length };
}

/** Simulated-mode only: replay Opus's own scheduled work (vendor replies, reminders, AI steps). */
export async function runSimulation(srId: string, action: SimAction) {
  if (opusMode() === "live") throw new Error("Simulation is disabled when OPUS_BASE_URL is set");
  const events = await simulateAction(srId, action);
  for (const e of events) await handleOpusEvent(e);
  return events.map((e) => e.eventType);
}

/* ------------------------------------------------------------------ */
/* Call A · new SR → Opus case (specs/01-spec-newSR.md)                */
/* Opus Case API: https://developer.opus.com/api-reference/v1-case     */
/* ------------------------------------------------------------------ */

const DEFAULT_CASE_API_URL = "https://operator.opus.com/api/v1";
/** Opus workflow input that receives all SR fields as JSON. */
export const INPUT_SR_FIELDS = "workflow_input_d7vg9o0mh";
/** Opus workflow input that receives the case id returned by initiate. */
export const INPUT_CASE_ID = "workflow_input_jqbe3hpl4";
// Types and display names of the two inputs, as declared on the workflow's Input node (spec 01, 3.2).
const INPUT_SR_FIELDS_TYPE = "json_string";
const INPUT_SR_FIELDS_DISPLAY = "Procurement Request Body";
const INPUT_CASE_ID_DISPLAY = "Case ID";
const OPUS_TIMEOUT_MS = 15_000;

/**
 * A failed Opus case call.
 * - config: portal or key misconfigured (missing settings, 401, unknown workflow).
 * - case_not_found: execute returned 404 for the stored case id; a new case is needed.
 * - call: Opus failed or timed out; retry with the same case id.
 */
export class OpusCaseError extends Error {
  constructor(public kind: "config" | "case_not_found" | "call", message: string) { super(message); }
}

const caseApiBase = () => (process.env.OPUS_CASE_API_URL?.trim() || DEFAULT_CASE_API_URL).replace(/\/+$/, "");
const initiatePath = () => "/case";
const executePath = (caseId: string) => `/case/${encodeURIComponent(caseId)}/execute`;

/** Live mode needs the workflow id and API key; simulated mode needs neither. */
function caseConfig(): { workflowId: string; apiKey: string } {
  const workflowId = process.env.OPUS_SR_WORKFLOW_ID?.trim() ?? "";
  const apiKey = process.env.OPUS_API_KEY?.trim() ?? "";
  if (opusMode() === "live") {
    if (!workflowId) throw new OpusCaseError("config", "OPUS_SR_WORKFLOW_ID is not set");
    if (!apiKey) throw new OpusCaseError("config", "OPUS_API_KEY is not set");
  }
  return { workflowId, apiKey };
}

/** POST to the Case API with only x-service-key (raw key) and content-type. */
async function postCase(path: string, body: unknown, apiKey: string): Promise<Response> {
  try {
    return await fetch(`${caseApiBase()}${path}`, {
      method: "POST",
      headers: { "x-service-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(OPUS_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new OpusCaseError("call", timedOut ? `timed out after ${OPUS_TIMEOUT_MS / 1000}s` : `network error: ${e instanceof Error ? e.message : e}`);
  }
}

const readJson = async (res: Response) => (await res.json().catch(() => ({}))) as Record<string, unknown>;

/** Run one Case API call and always write it to the outbound log (never the key). */
async function loggedCaseCall<T>(call: "A1" | "A2", path: string, body: Record<string, unknown>, run: () => Promise<{ value: T; result: string }>): Promise<T> {
  let result = "";
  try {
    const r = await run();
    result = r.result;
    return r.value;
  } catch (e) {
    result = e instanceof Error ? e.message : "failed";
    throw e;
  } finally {
    await recordOutbound({ call, name: CALL_NAMES[call], at: nowIso(), simulated: false, path: `POST ${path}`, payload: body, result });
  }
}

/** A1 · POST /case: start a case of the SR workflow. Returns the Opus caseId. */
export async function initiateCase(requestId: string, title: string, description: string): Promise<string> {
  const { workflowId, apiKey } = caseConfig();
  const body = { workflowId, title, description };
  const path = initiatePath();
  if (opusMode() === "simulated") {
    const caseId = `sim-case-${requestId.replace(/\D/g, "")}-${Math.random().toString(16).slice(2, 6)}`;
    await recordOutbound({ call: "A1", name: CALL_NAMES.A1, at: nowIso(), simulated: true, path: `POST ${path}`, payload: body, result: `Simulated Opus: caseId ${caseId}` });
    return caseId;
  }
  return loggedCaseCall("A1", path, body, async () => {
    const res = await postCase(path, body, apiKey);
    if (res.status === 401) throw new OpusCaseError("config", "initiate case: HTTP 401 (API key missing, invalid or expired)");
    if (res.status === 404) throw new OpusCaseError("config", `initiate case: HTTP 404 (workflow ${workflowId} not found)`);
    if (!res.ok) throw new OpusCaseError("call", `initiate case: HTTP ${res.status}`);
    const caseId = String((await readJson(res)).caseId ?? "").trim();
    if (!caseId) throw new OpusCaseError("call", `initiate case: HTTP ${res.status} without caseId`);
    return { value: caseId, result: `HTTP ${res.status} · caseId ${caseId}` };
  });
}

/** A2 · POST /case/{caseId}/execute: all SR fields (one JSON string) + the case id (str) as the workflow inputs. */
export async function executeCase(caseId: string, fields: Record<string, unknown>): Promise<void> {
  const { apiKey } = caseConfig();
  const body = {
    payload: {
      [INPUT_SR_FIELDS]: { value: JSON.stringify(flatten(fields)), type: INPUT_SR_FIELDS_TYPE, displayName: INPUT_SR_FIELDS_DISPLAY },
      [INPUT_CASE_ID]: { value: caseId, type: "str", displayName: INPUT_CASE_ID_DISPLAY },
    },
  };
  const path = executePath(caseId);
  if (opusMode() === "simulated") {
    await recordOutbound({ call: "A2", name: CALL_NAMES.A2, at: nowIso(), simulated: true, path: `POST ${path}`, payload: body, result: "Simulated Opus: case started" });
    return;
  }
  await loggedCaseCall("A2", path, body, async () => {
    const res = await postCase(path, body, apiKey);
    if (res.status === 401) throw new OpusCaseError("config", "execute case: HTTP 401 (API key missing, invalid or expired)");
    if (res.status === 404) throw new OpusCaseError("case_not_found", `execute case: HTTP 404 (case ${caseId} not found)`);
    if (!res.ok) throw new OpusCaseError("call", `execute case: HTTP ${res.status}`);
    const data = await readJson(res);
    if (data.success !== true) {
      const err = data.error ? ` · error ${JSON.stringify(data.error).slice(0, 300)}` : "";
      throw new OpusCaseError("call", `execute case: HTTP ${res.status}, success is not true${err}`);
    }
    return { value: undefined, result: `HTTP ${res.status} · ${String(data.message ?? "started")}` };
  });
}

/* ------------------------------------------------------------------ */
/* Off-platform task callback (specs/02-spec-approveServiceRequestR1.md) */
/* https://developer.opus.com/tasks/off-platform-task                  */
/* ------------------------------------------------------------------ */

/** Host Opus callbacks must point at: the host of OPUS_CASE_API_URL (default operator.opus.com). */
export function opusHost(): string {
  return new URL(caseApiBase()).host;
}

/**
 * A failed task callback.
 * - gone: 401/404, the token is spent or Opus no longer waits for this task.
 * - config: 422, the task does not declare the output sent.
 * - call: any other failure; the same callback may be retried.
 */
export class OpusCallbackError extends Error {
  constructor(public kind: "gone" | "config" | "call", message: string) { super(message); }
}

export interface TaskCallback {
  url: string;
  token: string;
  tokenHeader: string;
}

/**
 * Complete an off-platform task: POST { output_data, status: "success" } to its callback URL
 * with the token in the header Opus named. Values in output_data are bare (not { value, type }).
 * sim:// callbacks (simulated mode and seed data) are recorded, never sent.
 * The outbound log never holds the token.
 */
export async function completeOffPlatformTask(
  call: CallId, name: string, cb: TaskCallback, outputData: Record<string, string>,
): Promise<{ simulated: boolean }> {
  const body = { output_data: outputData, status: "success" };
  const u = new URL(cb.url);
  const path = `POST ${u.protocol === "sim:" ? cb.url : u.pathname}`;
  if (u.protocol === "sim:") {
    await recordOutbound({ call, name, at: nowIso(), simulated: true, path, payload: body, result: "Simulated Opus: task completed" });
    return { simulated: true };
  }
  let result = "";
  try {
    let res: Response;
    try {
      res = await fetch(cb.url, {
        method: "POST",
        headers: { "content-type": "application/json", [cb.tokenHeader]: cb.token },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(OPUS_TIMEOUT_MS),
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new OpusCallbackError("call", timedOut ? `timed out after ${OPUS_TIMEOUT_MS / 1000}s` : `network error: ${e instanceof Error ? e.message : e}`);
    }
    result = `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 404) throw new OpusCallbackError("gone", `task callback: HTTP ${res.status}`);
    if (res.status === 422) throw new OpusCallbackError("config", "task callback: HTTP 422 (output not declared on the task)");
    if (!res.ok) throw new OpusCallbackError("call", `task callback: HTTP ${res.status}`);
    return { simulated: false };
  } catch (e) {
    result = e instanceof Error ? e.message : "failed";
    throw e;
  } finally {
    await recordOutbound({ call, name, at: nowIso(), simulated: false, path, payload: body, result });
  }
}
