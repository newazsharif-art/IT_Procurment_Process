import { DashboardView, LinkButton } from "@/components/ui";
import { requireRole } from "@/lib/session";
import { requesterDashboard } from "@/lib/views";
import { fmtLongToday, greeting } from "@/lib/format";
import { toActivity, toPending } from "@/lib/present";

export default async function RequesterDashboard() {
  const user = await requireRole("requester");
  const d = await requesterDashboard(user);
  return (
    <DashboardView
      greeting={`${greeting()}, ${user.firstName}`}
      date={fmtLongToday()}
      needCount={d.pending.length}
      cards={d.cards}
      pending={toPending(d.pending)}
      activity={toActivity(d.activity)}
      actions={<LinkButton href="/requester/new" icon="add">New request</LinkButton>}
    />
  );
}
