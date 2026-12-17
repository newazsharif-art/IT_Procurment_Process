/**
 * RFQ email HTML (specs/05-spec-selectVendorsForRfq.md section 5.2): the sanitiser applied to the
 * email draft (it comes from an AI agent, then from the browser's editor), the portal's standard
 * draft, and helpers to read its text and subject line.
 * No "server-only": the seed script uses rfqEmailHtml too.
 */
import type { ServiceRequest } from "./types";
import { fmtDate } from "./format";

export const EMAIL_DRAFT_MAX = 20_000;

const ALLOWED = new Set(["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li"]);
const RENAMED: Record<string, string> = { div: "p" };
const DROP_WITH_CONTENT = "script|style|iframe|noscript|template|textarea|title|head|object|embed|svg|math";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Escapes a text run: bare < and >, and & that does not start an entity. */
function cleanText(s: string): string {
  return s
    .replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Keeps only p, br, strong, b, em, i, u, ul, ol, li (div becomes p), with no attributes. Other tags are
 * removed and their text kept; script, style, iframe and similar are removed with their content.
 */
export function sanitizeEmailHtml(input: unknown): string {
  if (typeof input !== "string") return "";
  let s = input.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  s = s.replace(new RegExp(`<(${DROP_WITH_CONTENT})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, "gi"), "");
  s = s.replace(new RegExp(`<\\/?(?:${DROP_WITH_CONTENT})\\b[^>]*>`, "gi"), "");
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;
  let out = "";
  let last = 0;
  for (let m = tag.exec(s); m; m = tag.exec(s)) {
    out += cleanText(s.slice(last, m.index));
    last = m.index + m[0].length;
    const name = m[2]!.toLowerCase();
    const t = RENAMED[name] ?? name;
    if (!ALLOWED.has(t)) continue;
    if (t === "br") out += m[1] ? "" : "<br>";
    else out += `<${m[1]}${t}>`;
  }
  out += cleanText(s.slice(last));
  // The editor can leave a list inside a paragraph (<p><ul>…</ul></p>), which is not valid HTML.
  return out.replace(/<p>(\s*<(?:ul|ol)>)/g, "$1").replace(/(<\/(?:ul|ol)>\s*)<\/p>/g, "$1").replace(/<p>\s*<\/p>/g, "");
}

function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", times: "×", ndash: "–", mdash: "—" };
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return named[e.toLowerCase()] ?? all;
  });
}

/** The visible text of an HTML fragment, whitespace collapsed. */
export function htmlText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<\/(p|li|div)>/gi, " ").replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

/** Text of the first paragraph that starts with "Subject:", without the prefix ("" if none). */
export function emailSubjectFromHtml(html: string): string {
  const blocks = html.split(/<\/?(?:p|li|ul|ol)>|<br>/i).map(htmlText).filter(Boolean);
  for (const b of blocks) {
    const m = /^subject\s*:\s*(.+)$/i.exec(b);
    if (m) return m[1]!.trim();
  }
  return "";
}

/** Same text, ignoring markup differences the editor may introduce: used to tell whether a draft was edited. */
export function sameEmailDraft(a: string, b: string): boolean {
  const norm = (h: string) => sanitizeEmailHtml(h).replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " ").replace(/> </g, "><").trim();
  return norm(a) === norm(b);
}

export const rfqSubject = (sr: Pick<ServiceRequest, "requestId" | "hardwareType" | "quantity">) =>
  `[${sr.requestId}] RFQ – ${sr.hardwareType} × ${sr.quantity}`;

/**
 * The portal's standard RFQ email, used when Opus sends no draft: the same template as the Email RFQ
 * Generator's (samples/spec05). Only requestId, quantity, hardwareType, deliveryAddress and neededBy.
 */
export function rfqEmailHtml(sr: Pick<ServiceRequest, "requestId" | "hardwareType" | "quantity" | "deliveryAddress" | "neededBy">): string {
  const e = escapeHtml;
  return (
    `<p><strong>Subject: ${e(rfqSubject(sr))}</strong></p>` +
    `<p>Dear vendor,</p>` +
    `<p>Please quote for ${e(String(sr.quantity))} × ${e(sr.hardwareType)}, delivered to ${e(sr.deliveryAddress)} by ${e(fmtDate(sr.neededBy))}. Include:</p>` +
    `<ul><li>Unit price and currency</li><li>Quote validity</li><li>Stock available</li><li>Delivery lead time</li><li>Warranty and full specification</li></ul>` +
    `<p>Keep the subject line when you reply.</p>`
  );
}
