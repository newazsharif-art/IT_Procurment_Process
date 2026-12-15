import { handle, readJson, unauthorized } from "@/lib/api";
import { apiUser } from "@/lib/session";
import { confirmVendor } from "@/lib/workflow";

export async function POST(req: Request, { params }: { params: Promise<{ srId: string }> }) {
  const u = await apiUser("itp");
  if (!u) return unauthorized();
  const { srId } = await params;
  return handle(async () => {
    const b = await readJson<{ optionId: string; reason: string; reasonOther?: string }>(req);
    return confirmVendor(u, srId, b.optionId, b.reason, b.reasonOther ?? "");
  });
}
