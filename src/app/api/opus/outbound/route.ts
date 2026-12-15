import { handle, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { listOutbound } from "@/lib/repo";
import { opusMode } from "@/lib/opus/client";

export const dynamic = "force-dynamic";

/** The flat-JSON payloads the portal sent (or, in simulated mode, would have sent) to Opus. */
export async function GET() {
  const u = await apiUser();
  if (!u) return unauthorized();
  return handle(async () => ({ mode: opusMode(), calls: await listOutbound(50) }));
}
