"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_USERS, isRole, ROLE_COOKIE } from "@/lib/session";

export async function loginAs(role: string) {
  if (!isRole(role)) redirect("/");
  const c = await cookies();
  c.set(ROLE_COOKIE, role, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 7 });
  redirect(DEMO_USERS[role].home);
}

export async function logout() {
  const c = await cookies();
  c.delete(ROLE_COOKIE);
  redirect("/");
}
