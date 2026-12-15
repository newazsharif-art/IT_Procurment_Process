import { json, unauthorized } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getSessionUser();
  return u ? json(u) : unauthorized();
}
