import type { SrStatus, TaskType, Role } from "./types";
import { round2 } from "./format";

export const SST_RATE = 0.08;
export const ASSET_THRESHOLD = 1000;

export const SCORING_WEIGHTS = [
  { key: "scorePrice", label: "Price", weight: 40 },
  { key: "scoreLeadTime", label: "Lead time", weight: 20 },
  { key: "scoreSpecFit", label: "Spec fit", weight: 15 },
  { key: "scoreWarranty", label: "Warranty", weight: 10 },
  { key: "scoreVendorPriority", label: "Vendor priority", weight: 10 },
  { key: "scoreTerms", label: "Terms", weight: 5 },
] as const;

export const CHOICE_REASONS = ["Best price", "Fastest delivery", "Preferred brand", "Other"] as const;

export function accountAssignmentFor(unitPrice: number): "COST_CENTRE" | "ASSET" {
  return unitPrice >= ASSET_THRESHOLD ? "ASSET" : "COST_CENTRE";
}

export function accountAssignmentLabel(a: string): string {
  return a === "ASSET" ? "Asset" : "Cost centre";
}

export function poTotals(quantity: number, unitPrice: number) {
  const subtotal = round2(quantity * unitPrice);
  const sst = round2(subtotal * SST_RATE);
  return { subtotal, sst, total: round2(subtotal + sst) };
}

export function estimate(quantity: number, placeholder: number) {
  return round2((quantity || 0) * (placeholder || 0));
}

export const TASK_STATUS: Record<TaskType, SrStatus> = {
  HOD_SR_REVIEW: "WITH_HOD",
  REQUESTER_REVISION: "RETURNED",
  VENDOR_SELECTION: "SELECT_VENDORS",
  VENDOR_CHOICE: "SCORES_READY",
  PO_FIRST_REVIEW: "PO_FIRST_REVIEW",
  PO_HOD_REVISION: "PO_WITH_HOD",
  PO_SECOND_REVIEW: "PO_SECOND_REVIEW",
};

/** Requester-facing labels (section 5.1) */
export const REQUESTER_LABEL: Record<SrStatus, string> = {
  DRAFT: "Draft",
  AI_REVIEW: "AI agent checks",
  WITH_HOD: "With HOD",
  RETURNED: "Returned to requester · Round 1",
  RFQ_DRAFTING: "With IT Procurement",
  SELECT_VENDORS: "With IT Procurement",
  WAITING_FOR_QUOTES: "Waiting for quotes",
  SCORING: "Waiting for quotes",
  SCORES_READY: "With IT Procurement",
  PO_DRAFTING: "With IT Procurement",
  PO_FIRST_REVIEW: "With IT Procurement",
  PO_WITH_HOD: "With HOD",
  PO_SECOND_REVIEW: "With IT Procurement",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

/** Staff-facing labels (HOD, IT Procurement) */
export const STAFF_LABEL: Record<SrStatus, string> = {
  DRAFT: "Draft",
  AI_REVIEW: "AI agent checks",
  WITH_HOD: "With HOD",
  RETURNED: "Returned to requester · Round 1",
  RFQ_DRAFTING: "Drafting RFQ email",
  SELECT_VENDORS: "Select vendors",
  WAITING_FOR_QUOTES: "Waiting for quotes",
  SCORING: "AI scoring",
  SCORES_READY: "Scores ready",
  PO_DRAFTING: "PO drafting",
  PO_FIRST_REVIEW: "PO first review",
  PO_WITH_HOD: "PO with HOD",
  PO_SECOND_REVIEW: "PO second review",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export type ChipTone = "neutral" | "primary" | "secondary" | "tertiary" | "success" | "warning" | "error";

export function statusTone(s: SrStatus): ChipTone {
  switch (s) {
    case "COMPLETED": return "success";
    case "CANCELLED": return "error";
    case "RETURNED": return "warning";
    case "WAITING_FOR_QUOTES": return "warning";
    case "AI_REVIEW":
    case "SCORING":
    case "RFQ_DRAFTING":
    case "PO_DRAFTING": return "tertiary";
    case "DRAFT": return "neutral";
    case "SCORES_READY":
    case "SELECT_VENDORS":
    case "PO_FIRST_REVIEW":
    case "PO_SECOND_REVIEW": return "primary";
    default: return "secondary";
  }
}

/** Label for WITH_HOD in round 1 (revisionRound 0), spec 02 section 4. RETURNED only happens in round 1. */
export const WITH_HOD_R1_LABEL = "Waiting for HOD approval · Round 1";
/** Label for WITH_HOD in round 2 (revisionRound 1), spec 04 section 4. */
export const WITH_HOD_R2_LABEL = "Waiting for HOD approval · Round 2";

export function statusLabel(s: SrStatus, role: Role, revisionRound?: number): string {
  if (s === "WITH_HOD" && revisionRound === 0) return WITH_HOD_R1_LABEL;
  if (s === "WITH_HOD" && revisionRound === 1) return WITH_HOD_R2_LABEL;
  return role === "requester" ? REQUESTER_LABEL[s] : STAFF_LABEL[s];
}

export const OPEN_STATUSES: SrStatus[] = [
  "AI_REVIEW", "WITH_HOD", "RETURNED", "RFQ_DRAFTING", "SELECT_VENDORS", "WAITING_FOR_QUOTES", "SCORING",
  "SCORES_READY", "PO_DRAFTING", "PO_FIRST_REVIEW", "PO_WITH_HOD", "PO_SECOND_REVIEW",
];

/** Statuses IT Procurement works with */
export const ITP_STATUSES: SrStatus[] = [
  "RFQ_DRAFTING", "SELECT_VENDORS", "WAITING_FOR_QUOTES", "SCORING", "SCORES_READY", "PO_DRAFTING",
  "PO_FIRST_REVIEW", "PO_WITH_HOD", "PO_SECOND_REVIEW",
];

export const EMAIL_RE = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

export function parseEmails(s: string): string[] {
  return s.split(",").map((x) => x.trim()).filter(Boolean);
}
