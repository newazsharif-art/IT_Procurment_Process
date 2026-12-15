import "server-only";
/**
 * The one module that talks to Opus (calls A–I, section 10.2).
 * - Live mode (OPUS_BASE_URL set): POST the flat JSON to Opus.
 * - Simulated mode (no OPUS_BASE_URL): record the payload and immediately apply the events
 *   Opus would send back, through the same handler as POST /api/opus/events.
 */
import { recordOutbound } from "../repo";
import { handleOpusEvent } from "./events";
import { simulateAction, simulateCall, type SimAction } from "./simulator";
import { nowIso } from "../format";

export type CallId = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I";
export type FlatPayload = Record<string, string | number | boolean>;

export const CALL_NAMES: Record<CallId, string> = {
  A: "Start intake workflow",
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

function liveUrl(call: CallId, p: FlatPayload): string {
  const base = process.env.OPUS_BASE_URL!.replace(/\/$/, "");
  // Exact Opus URLs are to be confirmed with the Opus team (spec 12.5).
  if (call === "A") return `${base}/workflows/it-procurement-intake/start`;
  if (call === "E") return `${base}/rfq/close`;
  return `${base}/tasks/${encodeURIComponent(String(p.opusTaskId))}/complete`;
}

export async function callOpus(call: CallId, payload: Record<string, unknown>): Promise<{ simulated: boolean; events: number }> {
  const flat = flatten(payload);
  if (opusMode() === "live") {
    const res = await fetch(liveUrl(call, flat), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPUS_API_KEY ?? ""}`,
        "x-api-key": process.env.OPUS_API_KEY ?? "",
      },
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
