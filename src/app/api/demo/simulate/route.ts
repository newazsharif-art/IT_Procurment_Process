import { handle, json, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { opusMode, runSimulation } from "@/lib/opus/client";
import type { SimAction } from "@/lib/opus/simulator";
import { simulateHodTaskDispatch } from "@/lib/opus/tasks";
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
    if (b.action === "advance" && (await getSR(b.requestId))?.status === "AI_REVIEW") {
      return { ok: true, events: await simulateHodTaskDispatch(b.requestId) };
    }
    const events = await runSimulation(b.requestId, b.action);
    return { ok: true, events };
  });
}
