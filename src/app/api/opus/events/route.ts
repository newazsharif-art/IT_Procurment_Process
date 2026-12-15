import { checkOpusKey, handle, json } from "@/lib/api";
import { handleOpusEvent } from "@/lib/opus/events";
import type { OpusEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Opus External Service node → portal. Flat JSON with eventType and eventId (idempotent).
 * Auth: shared key OPUS_EVENTS_API_KEY in the "x-api-key" header (or "Authorization: Bearer <key>").
 */
export async function POST(req: Request) {
  const denied = checkOpusKey(req);
  if (denied) return denied;
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Body must be JSON" }, 400); }
  return handle(async () => {
    const r = await handleOpusEvent(body as OpusEvent);
    return { ok: true, ...r };
  });
}
