import { handle } from "@/lib/api";
import { getCompanies, getHardware, getPeople, getVendors } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => ({
    hardware: await getHardware(),
    vendors: await getVendors(),
    companies: await getCompanies(),
    people: (await getPeople()).map((p) => ({ name: p.name, email: p.email, department: p.department, role: p.role })),
  }));
}
