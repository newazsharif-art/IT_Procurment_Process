import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { listSRs } from "@/lib/repo";
import { saveRequest, type RequestInput } from "@/lib/workflow";
import { ITP_STATUSES } from "@/lib/rules";

export const dynamic = "force-dynamic";

/** Requests visible to the current role. Requesters never get quotation prices or scores. */
export async function GET() {
  const u = await apiUser();
  if (!u) return unauthorized();
  return handle(async () => {
    const all = await listSRs();
    const list =
      u.role === "requester" ? all.filter((s) => s.requesterEmail === u.email)
      : u.role === "hod" ? all.filter((s) => s.hodEmail === u.email && s.status !== "DRAFT")
      : all.filter((s) => ITP_STATUSES.includes(s.status) || s.status === "COMPLETED" || s.status === "CANCELLED");
    return { role: u.role, count: list.length, requests: list };
  });
}

/** Create a request: { ...fields, submit: boolean, draftId?: string } */
export async function POST(req: Request) {
  const u = await apiUser("requester");
  if (!u) return unauthorized();
  return handle(async () => {
    const body = await readJson<Partial<RequestInput> & { submit?: boolean; draftId?: string }>(req);
    return saveRequest(u, body, body.draftId || null, !!body.submit);
  });
}
