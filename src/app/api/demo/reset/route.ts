import { json, safeEqual } from "@/lib/api";
import { resetDemo, storeKind } from "@/lib/repo";

export const dynamic = "force-dynamic";

/** Deletes only ipp: keys (SCAN + DEL) and reloads the seed data. Secret in "x-demo-secret" header or ?secret=. */
export async function POST(req: Request) {
  const expected = process.env.DEMO_RESET_SECRET || (process.env.NODE_ENV === "production" ? "" : "demo-reset");
  if (!expected) return json({ error: "DEMO_RESET_SECRET is not configured" }, 503);
  const given = req.headers.get("x-demo-secret") ?? new URL(req.url).searchParams.get("secret") ?? "";
  if (!safeEqual(given, expected)) return json({ error: "Invalid secret" }, 401);
  const r = await resetDemo();
  return json({ ok: true, store: storeKind(), ...r });
}
