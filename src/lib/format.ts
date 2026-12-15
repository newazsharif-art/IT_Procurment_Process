export const TZ = "Asia/Kuala_Lumpur";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Parts of a Date in MYT (UTC+8, no DST). */
export function mytParts(d: Date) {
  const t = new Date(d.getTime() + 8 * 3600_000);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth(),
    d: t.getUTCDate(),
    hh: t.getUTCHours(),
    mm: t.getUTCMinutes(),
    ss: t.getUTCSeconds(),
    dow: t.getUTCDay(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO 8601 with +08:00 offset. */
export function toMytIso(d: Date = new Date()): string {
  const p = mytParts(d);
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}:${pad(p.ss)}+08:00`;
}

export const nowIso = () => toMytIso(new Date());

/** Today's date (YYYY-MM-DD) in MYT. */
export function todayMyt(): string {
  return toMytIso().slice(0, 10);
}

/** Build a Date for a MYT wall-clock time. */
export function mytDate(ymd: string, hh = 0, mm = 0): Date {
  return new Date(`${ymd}T${pad(hh)}:${pad(mm)}:00+08:00`);
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function parse(v: string | Date): Date {
  if (v instanceof Date) return v;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00+08:00`);
  return new Date(v);
}

/** 15 Dec 2026 */
export function fmtDate(v: string | Date | undefined | null): string {
  if (!v) return "—";
  const d = parse(v);
  if (isNaN(d.getTime())) return "—";
  const p = mytParts(d);
  return `${p.d} ${MONTHS[p.m]} ${p.y}`;
}

/** 15 Dec (year added when not the current year) */
export function fmtShortDate(v: string | Date | undefined | null): string {
  if (!v) return "—";
  const d = parse(v);
  if (isNaN(d.getTime())) return "—";
  const p = mytParts(d);
  const cy = mytParts(new Date()).y;
  return p.y === cy ? `${p.d} ${MONTHS[p.m]}` : `${p.d} ${MONTHS[p.m]} ${p.y}`;
}

/** 15 Dec, 10:06 MYT (year added when not the current year) */
export function fmtDateTime(v: string | Date | undefined | null): string {
  if (!v) return "—";
  const d = parse(v);
  if (isNaN(d.getTime())) return "—";
  const p = mytParts(d);
  const cy = mytParts(new Date()).y;
  const date = p.y === cy ? `${p.d} ${MONTHS[p.m]}` : `${p.d} ${MONTHS[p.m]} ${p.y}`;
  return `${date}, ${pad(p.hh)}:${pad(p.mm)} MYT`;
}

/** Long weekday date for greetings: Tuesday, 15 Dec 2026 */
export function fmtLongToday(): string {
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const p = mytParts(new Date());
  return `${days[p.dow]}, ${p.d} ${MONTHS[p.m]} ${p.y}`;
}

export function greeting(): string {
  const h = mytParts(new Date()).hh;
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/** RM 4,500 (summaries) */
export function money(n: number | undefined | null): string {
  if (n === undefined || n === null || isNaN(n)) return "—";
  const isInt = Math.abs(n - Math.round(n)) < 0.005;
  return (
    "RM " +
    n.toLocaleString("en-MY", {
      minimumFractionDigits: isInt ? 0 : 2,
      maximumFractionDigits: isInt ? 0 : 2,
    })
  );
}

/** RM 845.00 (PO) */
export function moneyPo(n: number | undefined | null): string {
  if (n === undefined || n === null || isNaN(n)) return "—";
  return "RM " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** "2 days left", "5 h left", "passed" */
export function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Deadline passed";
  const h = Math.floor(ms / 3600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 24) return `1 day ${h - 24} h left`;
  if (h >= 1) return `${h} h left`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min left`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
}

export function isSameMonthMyt(iso: string | undefined): boolean {
  if (!iso) return false;
  const a = mytParts(new Date(iso));
  const b = mytParts(new Date());
  return a.y === b.y && a.m === b.m;
}
