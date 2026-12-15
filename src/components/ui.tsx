"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Alert, Avatar, Box, Button, Card, CardContent, Chip, CircularProgress, Divider, Stack, Typography, useTheme,
} from "@mui/material";
import Icon from "./Icon";
import type { ChipTone } from "@/lib/rules";
import { fmtDateTime } from "@/lib/format";

/* ---------------- Chips ---------------- */

export function useToneColors() {
  const t = useTheme().palette.m3;
  return (tone: ChipTone | "neutral"): { bg: string; fg: string; border?: string } => {
    switch (tone) {
      case "primary": return { bg: t.primaryContainer, fg: t.onPrimaryContainer };
      case "secondary": return { bg: t.secondaryContainer, fg: t.onSecondaryContainer };
      case "tertiary": return { bg: t.tertiaryContainer, fg: t.onTertiaryContainer };
      case "success": return { bg: t.successContainer, fg: t.onSuccessContainer };
      case "warning": return { bg: t.warningContainer, fg: t.onWarningContainer };
      case "error": return { bg: t.errorContainer, fg: t.onErrorContainer };
      default: return { bg: "transparent", fg: t.onSurfaceVariant, border: t.outline };
    }
  };
}

const TONE_ICON: Partial<Record<ChipTone, string>> = {
  success: "check_circle", error: "cancel", warning: "schedule", tertiary: "auto_awesome",
};

export function ToneChip({ label, tone = "neutral", icon, size = "small" }: { label: string; tone?: ChipTone | "neutral"; icon?: string | null; size?: "small" | "medium" }) {
  const c = useToneColors()(tone);
  const ic = icon === null ? undefined : icon ?? TONE_ICON[tone as ChipTone];
  return (
    <Chip
      size={size}
      label={label}
      icon={ic ? <Icon name={ic} size={16} style={{ color: c.fg, marginLeft: 6 }} /> : undefined}
      sx={{ bgcolor: c.bg, color: c.fg, border: c.border ? `1px solid ${c.border}` : "none", height: size === "small" ? 26 : 32 }}
    />
  );
}

/* ---------------- Layout pieces ---------------- */

export function PageHeader({ title, subtitle, chips, actions, back }: { title: ReactNode; subtitle?: ReactNode; chips?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <Box sx={{ mb: 3 }}>
      {back && (
        <Button component={Link} href={back.href} size="small" startIcon={<Icon name="arrow_back" size={18} />} sx={{ ml: -1.5, mb: 1 }}>
          {back.label}
        </Button>
      )}
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" gap={2} flexWrap="wrap">
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
            <Typography variant="h2" component="h1">{title}</Typography>
            {chips}
          </Stack>
          {subtitle && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>{subtitle}</Typography>}
        </Box>
        {actions && <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">{actions}</Stack>}
      </Stack>
    </Box>
  );
}

export function SectionCard({ title, icon, children, tone = "default", action, dense, id }: { title?: ReactNode; icon?: string; children: ReactNode; tone?: "default" | "tertiary" | "info" | "primary"; action?: ReactNode; dense?: boolean; id?: string }) {
  const t = useTheme().palette.m3;
  const bg = tone === "tertiary" ? t.tertiaryContainer : tone === "info" ? t.surfaceContainer : tone === "primary" ? t.primaryContainer : t.surfaceContainerLow;
  const fg = tone === "tertiary" ? t.onTertiaryContainer : tone === "primary" ? t.onPrimaryContainer : t.onSurface;
  return (
    <Card component="section" aria-labelledby={id} sx={{ bgcolor: bg, color: fg, borderColor: tone === "default" ? t.outlineVariant : "transparent" }}>
      <CardContent sx={{ p: dense ? 2 : 3, "&:last-child": { pb: dense ? 2 : 3 } }}>
        {title && (
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
            <Stack direction="row" alignItems="center" gap={1}>
              {icon && <Icon name={icon} size={22} />}
              <Typography variant="h5" component="h2" id={id}>{title}</Typography>
            </Stack>
            {action}
          </Stack>
        )}
        {children}
      </CardContent>
    </Card>
  );
}

export function KeyValueGrid({ items, columns = 2 }: { items: { label: string; value: ReactNode; full?: boolean }[]; columns?: number }) {
  return (
    <Box component="dl" sx={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: 3, rowGap: 2, m: 0 }}>
      {items.map((i) => (
        <Box key={i.label} sx={{ gridColumn: i.full ? "1 / -1" : undefined, minWidth: 0 }}>
          <Typography component="dt" variant="caption" color="text.secondary">{i.label}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, mt: 0.25, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{i.value}</Typography>
        </Box>
      ))}
    </Box>
  );
}

export function InfoNote({ children, icon = "info", tone = "info" }: { children: ReactNode; icon?: string; tone?: "info" | "warning" | "tertiary" | "error" | "success" }) {
  const t = useTheme().palette.m3;
  const map = {
    info: [t.surfaceContainer, t.onSurfaceVariant],
    warning: [t.warningContainer, t.onWarningContainer],
    tertiary: [t.tertiaryContainer, t.onTertiaryContainer],
    error: [t.errorContainer, t.onErrorContainer],
    success: [t.successContainer, t.onSuccessContainer],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <Stack direction="row" gap={1.25} sx={{ bgcolor: bg, color: fg, borderRadius: 2, px: 2, py: 1.5 }} role="note">
      <Icon name={icon} size={20} style={{ marginTop: 1 }} />
      <Typography variant="body2" component="div" sx={{ color: "inherit" }}>{children}</Typography>
    </Stack>
  );
}

export function LinkButton({ href, children, variant = "contained", icon, size, disabled }: { href: string; children: ReactNode; variant?: "contained" | "text" | "outlined"; icon?: string; size?: "small" | "medium" | "large"; disabled?: boolean }) {
  return (
    <Button component={Link} href={href} variant={variant} size={size} disabled={disabled} startIcon={icon ? <Icon name={icon} size={18} /> : undefined}>
      {children}
    </Button>
  );
}

export function RefreshButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="text"
      startIcon={busy ? <CircularProgress size={16} /> : <Icon name="refresh" size={18} />}
      onClick={() => { setBusy(true); router.refresh(); setTimeout(() => setBusy(false), 600); }}
    >
      Refresh
    </Button>
  );
}

/* ---------------- Dashboard pieces ---------------- */

export interface CardData { label: string; count: number; href: string; tone: ChipTone }

export function CountCards({ cards }: { cards: CardData[] }) {
  const tone = useToneColors();
  const t = useTheme().palette.m3;
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))`, gap: 2, mb: 3 }}>
      {cards.map((c) => (
        <Card
          key={c.label}
          component={Link}
          href={c.href}
          sx={{ textDecoration: "none", color: "inherit", transition: "background-color .15s", "&:hover": { bgcolor: t.surfaceContainer }, "&:focus-visible": { outline: `3px solid ${t.primary}` } }}
        >
          <CardContent>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="body2" color="text.secondary">{c.label}</Typography>
              <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: tone(c.tone).bg, border: `1px solid ${t.outline}` }} />
            </Stack>
            <Typography variant="h2" component="p" sx={{ mt: 1 }}>{c.count}</Typography>
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}

export interface PendingData {
  key: string;
  title: string;
  subtitle: string;
  chips: { label: string; tone: ChipTone | "neutral" }[];
  action: { label: string; href: string };
  since: string;
}

export function PendingList({ items, empty = "Nothing is waiting for you." }: { items: PendingData[]; empty?: string }) {
  if (items.length === 0) return <Typography variant="body2" color="text.secondary">{empty}</Typography>;
  return (
    <Stack divider={<Divider flexItem />} component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
      {items.map((i) => (
        <Stack key={i.key} component="li" direction="row" alignItems="center" gap={2} sx={{ py: 1.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="p">{i.title}</Typography>
            <Typography variant="body2" color="text.secondary">{i.subtitle} · since {fmtDateTime(i.since)}</Typography>
            <Stack direction="row" gap={0.75} sx={{ mt: 0.75 }} flexWrap="wrap">
              {i.chips.map((c) => <ToneChip key={c.label} label={c.label} tone={c.tone} />)}
            </Stack>
          </Box>
          <LinkButton href={i.action.href} variant="contained" size="small">{i.action.label}</LinkButton>
        </Stack>
      ))}
    </Stack>
  );
}

const ACTOR_ICON: Record<string, string> = { PERSON: "person", OPUS: "bolt", OPUS_SCHEDULER: "schedule", AI_AGENT: "auto_awesome" };

export interface ActivityData { at: string; actorName: string; actorType: string; action: string; comment: string; title?: string }

export function ActivityTimeline({ items, showTitle, empty = "No activity yet." }: { items: ActivityData[]; showTitle?: boolean; empty?: string }) {
  const t = useTheme().palette.m3;
  if (items.length === 0) return <Typography variant="body2" color="text.secondary">{empty}</Typography>;
  const colors = (type: string) =>
    type === "AI_AGENT" ? [t.tertiaryContainer, t.onTertiaryContainer] : type === "PERSON" ? [t.secondaryContainer, t.onSecondaryContainer] : [t.primaryContainer, t.onPrimaryContainer];
  return (
    <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0 }}>
      {items.map((a, idx) => {
        const [bg, fg] = colors(a.actorType);
        return (
          <Box component="li" key={idx} sx={{ display: "flex", gap: 1.5, position: "relative", pb: idx === items.length - 1 ? 0 : 2 }}>
            {idx !== items.length - 1 && <Box sx={{ position: "absolute", left: 15, top: 34, bottom: 2, width: "2px", bgcolor: t.outlineVariant }} />}
            <Avatar sx={{ width: 32, height: 32, bgcolor: bg, color: fg, flexShrink: 0 }}>
              <Icon name={ACTOR_ICON[a.actorType] ?? "circle"} size={18} />
            </Avatar>
            <Box sx={{ minWidth: 0, pt: 0.25 }}>
              {showTitle && a.title && <Typography variant="caption" color="text.secondary">{a.title}</Typography>}
              <Typography variant="body2" sx={{ fontWeight: 500 }}>{a.action}</Typography>
              <Typography variant="caption" color="text.secondary">{a.actorName} · {fmtDateTime(a.at)}</Typography>
              {a.comment && <Typography variant="body2" sx={{ mt: 0.5, color: "text.secondary", whiteSpace: "pre-line" }}>“{a.comment}”</Typography>}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

export function DashboardView({ greeting, date, needCount, cards, pending, activity, actions }: { greeting: string; date: string; needCount: number; cards: CardData[]; pending: PendingData[]; activity: ActivityData[]; actions?: ReactNode }) {
  return (
    <>
      <PageHeader
        title={greeting}
        subtitle={<>{date} · <strong>{needCount} item{needCount === 1 ? "" : "s"} need{needCount === 1 ? "s" : ""} your action</strong></>}
        actions={<><RefreshButton />{actions}</>}
      />
      <CountCards cards={cards} />
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 3 }}>
        <SectionCard title="My pending items" icon="pending_actions" id="pending-h">
          <PendingList items={pending} />
        </SectionCard>
        <SectionCard title="Recent activity" icon="history" id="activity-h">
          <ActivityTimeline items={activity} showTitle />
        </SectionCard>
      </Box>
    </>
  );
}

/* ---------------- Simulation helpers ---------------- */

export function SimulationBar({ srId, actions, note }: { srId: string; actions: { action: "vendor-reply" | "reminder" | "advance"; label: string; icon: string }[]; note?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTheme().palette.m3;
  if (actions.length === 0) return null;
  return (
    <Box sx={{ border: `1px dashed ${t.outline}`, borderRadius: 2, p: 1.5, mb: 3 }}>
      <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
        <ToneChip label="Simulated Opus" tone="neutral" icon="science" />
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 200 }}>
          {note ?? "No Opus connection is configured, so the portal plays Opus's part. Use these to trigger what Opus would do next."}
        </Typography>
        {actions.map((a) => (
          <Button
            key={a.action}
            size="small"
            variant="outlined"
            disabled={!!busy}
            startIcon={busy === a.action ? <CircularProgress size={14} /> : <Icon name={a.icon} size={18} />}
            onClick={async () => {
              setBusy(a.action); setError(null);
              const res = await fetch(`/api/demo/simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId: srId, action: a.action }) });
              const j = await res.json().catch(() => ({}));
              setBusy(null);
              if (!res.ok) setError(j.error ?? "Simulation failed");
              router.refresh();
            }}
          >
            {a.label}
          </Button>
        ))}
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
    </Box>
  );
}

/* ---------------- Form submit helper ---------------- */

export async function postJson(url: string, body: unknown): Promise<{ ok: boolean; data: { error?: string; fields?: Record<string, string>; [k: string]: unknown } }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { error: "Network error. Try again." } };
  }
}
