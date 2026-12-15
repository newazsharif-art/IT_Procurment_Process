import { handle, json, safeEqual } from "@/lib/api";
import { handleOpusEvent } from "@/lib/opus/events";
import type { OpusEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Opus External Service node → portal. Flat JSON with eventType and eventId (idempotent).
 * Auth: shared key OPUS_EVENTS_API_KEY in the "x-api-key" header (or "Authorization: Bearer <key>").
 */
export async function POST(req: Request) {
  const expected = process.env.OPUS_EVENTS_API_KEY;
  const given = req.headers.get("x-api-key") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (expected) {
    if (!safeEqual(given, expected)) return json({ error: "Invalid API key" }, 401);
  } else if (process.env.NODE_ENV === "production") {
    return json({ error: "OPUS_EVENTS_API_KEY is not configured" }, 503);
  }
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Body must be JSON" }, 400); }
  return handle(async () => {
    const r = await handleOpusEvent(body as OpusEvent);
    return { ok: true, ...r };
  });
}
