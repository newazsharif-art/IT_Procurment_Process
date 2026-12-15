import { checkOpusKey, handle, json } from "@/lib/api";
import { dispatchTaskType, handleTaskDispatch } from "@/lib/opus/tasks";

export const dynamic = "force-dynamic";

/**
 * Opus off-platform task dispatch → portal (specs/02-spec-approveServiceRequestR1.md, section 3).
 * Webhook URL: /api/opus/tasks?taskType=WITH_HOD_R1 (the query parameter names the task),
 * with the header x-api-key: OPUS_EVENTS_API_KEY.
 * Replies at once: 2xx acknowledges; the decision goes back later through the task's callback.
 */
export async function POST(req: Request) {
  const denied = checkOpusKey(req);
  if (denied) return denied;
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Body must be JSON" }, 400); }
  return handle(() => handleTaskDispatch(dispatchTaskType(new URL(req.url).searchParams.get("taskType")), body));
}
