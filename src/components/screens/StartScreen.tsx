"use client";
import { useTransition } from "react";
import { Avatar, Box, ButtonBase, Card, CardContent, Stack, Typography, useTheme } from "@mui/material";
import Icon from "../Icon";
import { ToneChip } from "../ui";
import { loginAs } from "@/app/actions";
import { useThemeMode } from "../ThemeRegistry";
import { IconButton, Tooltip } from "@mui/material";

const ROLES = [
  { role: "requester", label: "Log in as Requester", name: "Aisyah Rahman", initials: "AR", line: "Raise and track requests" },
  { role: "hod", label: "Log in as HOD", name: "Daniel Lim", initials: "DL", line: "Approve requests, revise POs" },
  { role: "itp", label: "Log in as IT Procurement", name: "Priya Nair", initials: "PN", line: "Source vendors, approve POs" },
] as const;

export default function StartScreen() {
  const t = useTheme().palette.m3;
  const { mode, toggle } = useThemeMode();
  const [pending, start] = useTransition();
  return (
    <Box component="main" sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: t.background, p: 4, position: "relative" }}>
      <Tooltip title={mode === "light" ? "Switch to dark theme" : "Switch to light theme"}>
        <IconButton onClick={toggle} aria-label={mode === "light" ? "Switch to dark theme" : "Switch to light theme"} sx={{ position: "absolute", top: 16, right: 16 }}>
          <Icon name={mode === "light" ? "dark_mode" : "light_mode"} size={22} />
        </IconButton>
      </Tooltip>
      <Card sx={{ width: 560, borderRadius: 4 }}>
        <CardContent sx={{ p: 5, "&:last-child": { pb: 5 } }}>
          <Stack alignItems="center" textAlign="center" gap={1.5}>
            <Box sx={{ width: 56, height: 56, borderRadius: 3, bgcolor: t.primary, color: t.onPrimary, display: "grid", placeItems: "center" }} aria-hidden>
              <Icon name="inventory_2" size={32} />
            </Box>
            <Typography variant="h3" component="h1">IT Procurement Request Portal</Typography>
            <ToneChip label="Demo" tone="secondary" icon={null} />
            <Typography variant="body1" color="text.secondary">Choose who you want to log in as. Each role opens its own dashboard.</Typography>
          </Stack>
          <Stack gap={1.5} sx={{ mt: 4 }}>
            {ROLES.map((r) => (
              <ButtonBase
                key={r.role}
                onClick={() => start(() => loginAs(r.role))}
                disabled={pending}
                aria-label={`${r.label}: ${r.name}, ${r.line}`}
                sx={{
                  justifyContent: "flex-start", textAlign: "left", borderRadius: 3, p: 2, gap: 2, width: "100%",
                  border: `1px solid ${t.outlineVariant}`, bgcolor: t.surfaceContainerLow,
                  "&:hover": { bgcolor: t.surfaceContainerHigh },
                  "&.Mui-focusVisible": { outline: `3px solid ${t.primary}`, outlineOffset: 2 },
                }}
              >
                <Avatar sx={{ bgcolor: t.primaryContainer, color: t.onPrimaryContainer, width: 48, height: 48, fontWeight: 500 }}>{r.initials}</Avatar>
                <Box sx={{ flex: 1 }}>
                  <Typography variant="h5" component="span" sx={{ display: "block" }}>{r.label}</Typography>
                  <Typography variant="body2" color="text.secondary">{r.name}, {r.line.toLowerCase()}</Typography>
                </Box>
                <Icon name="arrow_forward" size={22} />
              </ButtonBase>
            ))}
          </Stack>
          <Stack direction="row" gap={1} sx={{ mt: 3, color: t.onSurfaceVariant }}>
            <Icon name="info" size={18} />
            <Typography variant="body2" color="text.secondary">
              Demo only: no password needed. People and data are samples. You can switch role later from the View as menu.
            </Typography>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
