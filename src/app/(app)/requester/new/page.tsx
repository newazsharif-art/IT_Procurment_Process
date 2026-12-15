import { notFound } from "next/navigation";
import RequestForm from "@/components/screens/RequestForm";
import { requireRole } from "@/lib/session";
import { getCompanies, getHardware, getPeople, getSR } from "@/lib/repo";
import { COUNTRIES, DEPARTMENTS, REQUEST_TYPES } from "@/lib/seed/data";
import { addDaysYmd, todayMyt } from "@/lib/format";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ draft?: string; saved?: string; failed?: string }> }) {
  const user = await requireRole("requester");
  const { draft: draftId, saved, failed } = await searchParams;
  const draft = draftId ? await getSR(draftId) : null;
  if (draftId && (!draft || draft.requesterEmail !== user.email || draft.status !== "DRAFT")) notFound();
  const people = await getPeople();
  const me = people.find((p) => p.email === user.email);
  const hods = people.filter((p) => p.role === "hod" || p.email === "rajesh.kumar@company.example").map((p) => ({ name: p.name, email: p.email }));
  return (
    <RequestForm
      key={draftId ?? "new"}
      draft={draft}
      errorNotice={failed && draft ? `We couldn't submit to Opus. Your request is saved as draft ${draft.requestId}; try again.` : undefined}
      notice={saved && draft ? `Draft ${draft.requestId} saved. You can continue it from My requests.` : undefined}
      options={{
        hardware: await getHardware(),
        companies: (await getCompanies()).map((c) => ({ companyName: c.companyName, businessUnit: c.businessUnit })),
        countries: COUNTRIES,
        departments: DEPARTMENTS,
        requestTypes: REQUEST_TYPES,
        hods,
        minDate: addDaysYmd(todayMyt(), 1),
      }}
      defaults={{
        country: me?.country ?? "Malaysia", businessUnit: me?.businessUnit ?? "GB", companyName: me?.companyName ?? "Gamuda Berhad",
        departmentName: me?.department ?? "Information Technology", costCentre: me?.costCentre ?? "", requestType: REQUEST_TYPES[0]!,
        hardwareType: "", quantity: "1", requestedFor: user.email, description: "", deliveryAddress: "", neededBy: "",
        hodEmail: me?.hodEmail ?? "daniel.lim@company.example", justification: "",
      }}
    />
  );
}
