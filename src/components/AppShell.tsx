"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState, useTransition, type ReactNode } from "react";
import {
  AppBar, Avatar, Box, Button, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText,
  ListSubheader, Menu, MenuItem, Stack, Toolbar, Tooltip, Typography, useTheme,
} from "@mui/material";
import Icon from "./Icon";
import { useThemeMode } from "./ThemeRegistry";
import { ToneChip } from "./ui";
import { loginAs, logout } from "@/app/actions";
import type { Role } from "@/lib/types";

export const DRAWER_WIDTH = 280;

const NAV: Record<Role, { href: string; label: string; icon: string }[]> = {
  requester: [
    { href: "/requester", label: "Dashboard", icon: "dashboard" },
    { href: "/requester/new", label: "New request", icon: "add_circle" },
    { href: "/requester/requests", label: "My requests", icon: "list_alt" },
  ],
  hod: [
    { href: "/hod", label: "Dashboard", icon: "dashboard" },
    { href: "/hod/approvals", label: "Approvals", icon: "approval" },
    { href: "/hod/approvals?tab=po", label: "PO revisions", icon: "edit_document" },
  ],
  itp: [
    { href: "/itp", label: "Dashboard", icon: "dashboard" },
    { href: "/itp/queue", label: "Work queue", icon: "inbox" },
    { href: "/itp/rfqs", label: "RFQs", icon: "forward_to_inbox" },
    { href: "/itp/quotations", label: "Quotations", icon: "request_quote" },
    { href: "/itp/purchase-orders", label: "Purchase orders", icon: "receipt_long" },
  ],
};

const PEOPLE: { role: Role; label: string; name: string }[] = [
  { role: "requester", label: "Requester", name: "Aisyah Rahman" },
  { role: "hod", label: "HOD", name: "Daniel Lim" },
  { role: "itp", label: "IT Procurement", name: "Priya Nair" },
];

export interface ShellUser { role: Role; roleLabel: string; name: string; department: string }

function isActive(href: string, pathname: string, tab: string | null, role: Role): boolean {
  const [path, query] = href.split("?");
  if (query) return pathname === path && `tab=${tab}` === query;
  if (path === `/${role}`) return pathname === path;
  if (path === "/hod/approvals") return (pathname === path && tab !== "po") || pathname.startsWith("/hod/requests");
  if (path === "/hod/approvals?tab=po") return false;
  if (role === "hod" && pathname.startsWith("/hod/po")) return false;
  if (path === "/requester/requests") return pathname.startsWith("/requester/requests");
  if (path === "/itp/rfqs") return pathname === path || /\/itp\/requests\/[^/]+\/(vendors|rfq)/.test(pathname);
  if (path === "/itp/quotations") return pathname === path || /\/itp\/requests\/[^/]+\/quotations/.test(pathname);
  if (path === "/itp/purchase-orders") return pathname === path || pathname.startsWith("/itp/po/");
  return pathname === path;
}

function NavList({ role, badges }: { role: Role; badges: Record<string, number> }) {
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  const t = useTheme().palette.m3;
  return (
    <List aria-label="Main navigation" sx={{ px: 1.5 }} subheader={<ListSubheader sx={{ bgcolor: "transparent", lineHeight: "40px" }}>{PEOPLE.find((p) => p.role === role)!.label}</ListSubheader>}>
      {NAV[role].map((item) => {
        const active = isActive(item.href, pathname, tab, role) || (item.href === "/hod/approvals?tab=po" && (pathname.startsWith("/hod/po") || (pathname === "/hod/approvals" && tab === "po")));
        const badge = badges[item.href] ?? 0;
        return (
          <ListItemButton
            key={item.href}
            component={Link}
            href={item.href}
            aria-current={active ? "page" : undefined}
            sx={{
              borderRadius: 28, minHeight: 56, mb: 0.5, px: 2,
              bgcolor: active ? t.secondaryContainer : "transparent",
              color: active ? t.onSecondaryContainer : t.onSurfaceVariant,
              "&:hover": { bgcolor: active ? t.secondaryContainer : t.surfaceContainerHigh },
              "&.Mui-focusVisible": { outline: `3px solid ${t.primary}`, bgcolor: t.surfaceContainerHigh },
            }}
          >
            <ListItemIcon sx={{ minWidth: 40, color: "inherit" }}><Icon name={item.icon} size={22} fill={active} /></ListItemIcon>
            <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: active ? 700 : 500, fontSize: 14 } } }} />
            {badge > 0 && (
              <Box component="span" aria-label={`${badge} waiting`} sx={{ minWidth: 24, height: 24, px: 1, borderRadius: 12, bgcolor: t.primary, color: t.onPrimary, fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                {badge}
              </Box>
            )}
          </ListItemButton>
        );
      })}
    </List>
  );
}

export default function AppShell({ user, badges, simulated, storeKind, children }: { user: ShellUser; badges: Record<string, number>; simulated: boolean; storeKind: string; children: ReactNode }) {
  const { mode, toggle } = useThemeMode();
  const t = useTheme().palette.m3;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [pending, start] = useTransition();
  const initials = user.name.split(" ").map((s) => s[0]).join("").slice(0, 2);

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: t.background }}>
      <a href="#main" className="skip-link">Skip to content</a>
      <AppBar position="fixed" elevation={0} sx={{ zIndex: (th) => th.zIndex.drawer + 1, bgcolor: t.surfaceContainerLow, color: t.onSurface, borderBottom: `1px solid ${t.outlineVariant}` }}>
        <Toolbar sx={{ height: 64, minHeight: "64px !important", gap: 1.5 }}>
          <Box sx={{ width: 36, height: 36, borderRadius: 2, bgcolor: t.primary, color: t.onPrimary, display: "grid", placeItems: "center" }} aria-hidden>
            <Icon name="inventory_2" size={22} />
          </Box>
          <Typography variant="h5" component="div" sx={{ fontSize: 18, whiteSpace: "nowrap" }}>IT Procurement Request Portal</Typography>
          <ToneChip label="Demo" tone="secondary" icon={null} />
          {simulated && (
            <Tooltip title="OPUS_BASE_URL is not set. The portal simulates Opus's events so the whole flow can be clicked through.">
              <span><ToneChip label="Simulated Opus" tone="neutral" icon="science" /></span>
            </Tooltip>
          )}
          {storeKind === "memory" && (
            <Tooltip title="No Upstash Redis credentials are set. Data is kept in memory and resets when the server restarts.">
              <span><ToneChip label="In-memory data" tone="neutral" icon="memory" /></span>
            </Tooltip>
          )}
          <Box sx={{ flex: 1 }} />
          <Button
            variant="outlined"
            onClick={(e) => setAnchor(e.currentTarget)}
            endIcon={<Icon name="arrow_drop_down" />}
            aria-haspopup="menu"
            aria-expanded={!!anchor}
            aria-controls="view-as-menu"
            disabled={pending}
            sx={{ borderRadius: 2, color: t.onSurface, borderColor: t.outline }}
          >
            View as {user.roleLabel}
          </Button>
          <Menu id="view-as-menu" anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
            {PEOPLE.map((p) => (
              <MenuItem key={p.role} selected={p.role === user.role} onClick={() => { setAnchor(null); start(() => loginAs(p.role)); }} sx={{ minWidth: 260 }}>
                <ListItemIcon><Icon name={p.role === user.role ? "radio_button_checked" : "radio_button_unchecked"} /></ListItemIcon>
                <ListItemText primary={p.label} secondary={p.name} />
              </MenuItem>
            ))}
            <Divider />
            <MenuItem onClick={() => { setAnchor(null); start(() => logout()); }}>
              <ListItemIcon><Icon name="logout" /></ListItemIcon>
              <ListItemText primary="Log out" />
            </MenuItem>
          </Menu>
          <Tooltip title={mode === "light" ? "Switch to dark theme" : "Switch to light theme"}>
            <IconButton onClick={toggle} aria-label={mode === "light" ? "Switch to dark theme" : "Switch to light theme"} sx={{ color: t.onSurfaceVariant }}>
              <Icon name={mode === "light" ? "dark_mode" : "light_mode"} size={22} />
            </IconButton>
          </Tooltip>
          <Stack direction="row" alignItems="center" gap={1.25} sx={{ pl: 1 }}>
            <Avatar sx={{ bgcolor: t.primaryContainer, color: t.onPrimaryContainer, width: 36, height: 36, fontSize: 14, fontWeight: 500 }}>{initials}</Avatar>
            <Box sx={{ lineHeight: 1.1 }}>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>{user.name}</Typography>
              <Typography variant="caption" color="text.secondary">{user.department}</Typography>
            </Box>
          </Stack>
        </Toolbar>
      </AppBar>
      <Drawer
        variant="permanent"
        sx={{ width: DRAWER_WIDTH, flexShrink: 0, "& .MuiDrawer-paper": { width: DRAWER_WIDTH, boxSizing: "border-box", bgcolor: t.surfaceContainerLow, borderRight: `1px solid ${t.outlineVariant}` } }}
      >
        <Toolbar sx={{ height: 64, minHeight: "64px !important" }} />
        <Suspense fallback={null}>
          <NavList role={user.role} badges={badges} />
        </Suspense>
      </Drawer>
      <Box component="main" id="main" tabIndex={-1} sx={{ flex: 1, minWidth: 0, pt: "64px", outline: "none" }}>
        <Box sx={{ maxWidth: 1160, mx: "auto", px: 4, py: 4 }}>{children}</Box>
      </Box>
    </Box>
  );
}

