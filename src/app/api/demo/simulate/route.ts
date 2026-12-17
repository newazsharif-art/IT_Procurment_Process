import { handle, json, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { opusMode, runSimulation } from "@/lib/opus/client";
import type { SimAction } from "@/lib/opus/simulator";
import {
  simulateHodTaskDispatch, simulatePoReviewTaskDispatch, simulatePoRevisionTaskDispatch, simulatePoSecondReviewTaskDispatch, simulateScoringTaskDispatch,
  simulateVendorTaskDispatch,
} from "@/lib/opus/tasks";
import { getSR } from "@/lib/repo";

/** Simulated-Opus helper: vendor replies, reminders and AI steps that Opus would run on its own. */
export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return unauthorized();
  if (opusMode() === "live") return json({ error: "Simulation is off: OPUS_BASE_URL is set" }, 409);
  return handle(async () => {
    const b = await readJson<{ requestId: string; action: SimAction }>(req);
    if (!["vendor-reply", "reminder", "advance"].includes(b.action)) return json({ error: "Unknown action" }, 400);
    // AI review → HOD round-1 task arrives as an off-platform task dispatch, not as events (spec 02).
    const status = b.action === "advance" ? (await getSR(b.requestId))?.status : undefined;
    if (status === "AI_REVIEW") return { ok: true, events: await simulateHodTaskDispatch(b.requestId) };
    // HOD approved → Email RFQ Generator → vendor-selection off-platform task (spec 05).
    if (status === "RFQ_DRAFTING") return { ok: true, events: await simulateVendorTaskDispatch(b.requestId) };
    // RFQ closed → Assess Vendor Quotations → vendor-choice off-platform task (spec 06).
    if (status === "SCORING") return { ok: true, events: await simulateScoringTaskDispatch(b.requestId) };
    // Vendor chosen → Create Purchase Order → PO first-review off-platform task (spec 07).
    if (status === "PO_DRAFTING") return { ok: true, events: await simulatePoReviewTaskDispatch(b.requestId) };
    // PO sent to the HOD with no open task → "Purchase Order Revision" off-platform task (spec 08).
    if (status === "PO_WITH_HOD") return { ok: true, events: await simulatePoRevisionTaskDispatch(b.requestId) };
    // HOD sent the revision with no open task → "Approve Purchase Order - Round 2" off-platform task (spec 09).
    if (status === "PO_SECOND_REVIEW") return { ok: true, events: await simulatePoSecondReviewTaskDispatch(b.requestId) };
    const events = await runSimulation(b.requestId, b.action);
    // A last vendor reply closes the RFQ; the scores then arrive as the vendor-choice task.
    if ((await getSR(b.requestId))?.status === "SCORING") events.push(...(await simulateScoringTaskDispatch(b.requestId)));
    return { ok: true, events };
  });
}
