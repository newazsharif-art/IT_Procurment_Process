import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "./types";

export const ROLE_COOKIE = "ipp_role";
export const THEME_COOKIE = "ipp_theme";

export interface DemoUser {
  role: Role;
  roleLabel: string;
  name: string;
  firstName: string;
  email: string;
  department: string;
  home: string;
}

export const DEMO_USERS: Record<Role, DemoUser> = {
  requester: { role: "requester", roleLabel: "Requester", name: "Aisyah Rahman", firstName: "Aisyah", email: "aisyah.rahman@company.example", department: "Information Technology", home: "/requester" },
  hod: { role: "hod", roleLabel: "HOD", name: "Daniel Lim", firstName: "Daniel", email: "daniel.lim@company.example", department: "Information Technology", home: "/hod" },
  itp: { role: "itp", roleLabel: "IT Procurement", name: "Priya Nair", firstName: "Priya", email: "priya.nair@company.example", department: "IT Procurement", home: "/itp" },
};

export function isRole(v: unknown): v is Role {
  return v === "requester" || v === "hod" || v === "itp";
}

export async function getSessionUser(): Promise<DemoUser | null> {
  const c = await cookies();
  const r = c.get(ROLE_COOKIE)?.value;
  return isRole(r) ? DEMO_USERS[r] : null;
}

/** For pages: redirect to Start if not logged in, or to the role's dashboard if the role can't open this page. */
export async function requireRole(...roles: Role[]): Promise<DemoUser> {
  const u = await getSessionUser();
  if (!u) redirect("/");
  if (roles.length && !roles.includes(u.role)) redirect(u.home);
  return u;
}

/** For API route handlers: returns the user, or null (caller returns 401/403). */
export async function apiUser(...roles: Role[]): Promise<DemoUser | null> {
  const u = await getSessionUser();
  if (!u) return null;
  if (roles.length && !roles.includes(u.role)) return null;
  return u;
}
