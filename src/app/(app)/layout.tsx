import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { navBadges } from "@/lib/views";
import { opusMode } from "@/lib/opus/client";
import { storeKind } from "@/lib/repo";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const badges = await navBadges(user.role, user);
  return (
    <AppShell
      user={{ role: user.role, roleLabel: user.roleLabel, name: user.name, department: user.department }}
      badges={badges}
      simulated={opusMode() === "simulated"}
      storeKind={storeKind()}
    >
      {children}
    </AppShell>
  );
}
