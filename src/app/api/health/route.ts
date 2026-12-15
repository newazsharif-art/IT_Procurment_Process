import { json } from "@/lib/api";
import { storeKind, ensureSeeded } from "@/lib/repo";
import { opusMode } from "@/lib/opus/client";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureSeeded();
  return json({ ok: true, store: storeKind(), opus: opusMode(), blob: !!process.env.BLOB_READ_WRITE_TOKEN, time: new Date().toISOString() });
}
