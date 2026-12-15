import { DashboardView, LinkButton } from "@/components/ui";
import { requireRole } from "@/lib/session";
import { itpDashboard } from "@/lib/views";
import { fmtLongToday, greeting } from "@/lib/format";
import { toActivity, toPending } from "@/lib/present";

export default async function ItpDashboard() {
  const user = await requireRole("itp");
  const d = await itpDashboard();
  return (
    <DashboardView
      greeting={`${greeting()}, ${user.firstName}`}
      date={fmtLongToday()}
      needCount={d.pending.length}
      cards={d.cards}
      pending={toPending(d.pending)}
      activity={toActivity(d.activity)}
      actions={<LinkButton href="/itp/queue" variant="outlined" icon="inbox">Work queue</LinkButton>}
    />
  );
}
