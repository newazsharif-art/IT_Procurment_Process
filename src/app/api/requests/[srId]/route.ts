import { handle, json, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { getActivity, getChoice, getRfqBundle, getSR } from "@/lib/repo";
import { visibleActivity } from "@/lib/views";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ srId: string }> }) {
  const u = await apiUser();
  if (!u) return unauthorized();
  const { srId } = await params;
  return handle(async () => {
    const sr = await getSR(srId);
    if (!sr || (u.role === "requester" && sr.requesterEmail !== u.email) || (u.role === "hod" && sr.hodEmail !== u.email)) {
      return json({ error: "Not found" }, 404);
    }
    const activity = visibleActivity(await getActivity(srId), u.role);
    if (u.role !== "itp") return { request: sr, activity };
    return { request: sr, activity, rfq: await getRfqBundle(srId), choice: await getChoice(srId) };
  });
}
