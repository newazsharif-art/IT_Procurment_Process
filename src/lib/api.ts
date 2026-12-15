import "server-only";
import { NextResponse } from "next/server";
import { ApiError } from "./workflow";
import { EventError } from "./opus/events";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });
}

export async function handle(fn: () => Promise<unknown>) {
  try {
    const data = await fn();
    if (data instanceof Response) return data;
    return json(data ?? { ok: true });
  } catch (e) {
    if (e instanceof ApiError) return json({ ...e.extra, error: e.message, fields: e.fields ?? {} }, e.status);
    if (e instanceof EventError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, 500);
  }
}

export const unauthorized = () => json({ error: "Log in with the right demo role first" }, 401);

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(400, "Body must be JSON");
  }
}

/** Constant-time-ish string compare */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/**
 * Shared key Opus sends to /api/opus/events and /api/opus/tasks (OPUS_EVENTS_API_KEY), in the
 * "x-api-key" header or as "Authorization: Bearer <key>". Returns an error response, or null if allowed.
 */
export function checkOpusKey(req: Request): Response | null {
  const expected = process.env.OPUS_EVENTS_API_KEY;
  const given = req.headers.get("x-api-key") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (expected) {
    if (!safeEqual(given, expected)) return json({ error: "Invalid API key" }, 401);
  } else if (process.env.NODE_ENV === "production") {
    return json({ error: "OPUS_EVENTS_API_KEY is not configured" }, 503);
  }
  return null;
}
