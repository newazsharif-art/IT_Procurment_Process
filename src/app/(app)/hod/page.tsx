import { DashboardView } from "@/components/ui";
import { requireRole } from "@/lib/session";
import { hodDashboard } from "@/lib/views";
import { fmtLongToday, greeting } from "@/lib/format";
import { toActivity, toPending } from "@/lib/present";

export default async function HodDashboard() {
  const user = await requireRole("hod");
  const d = await hodDashboard(user);
  return (
    <DashboardView
      greeting={`${greeting()}, ${user.firstName}`}
      date={fmtLongToday()}
      needCount={d.pending.length}
      cards={d.cards}
      pending={toPending(d.pending)}
      activity={toActivity(d.activity)}
    />
  );
}
