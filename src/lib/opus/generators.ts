/**
 * Deterministic generators that stand in for Opus's AI agent in simulated mode
 * (and are reused to build seed data). Pure functions: no store access.
 */
import type {
  CompanyReference, HardwareCatalogue, PurchaseOrder, QuoteOption, RfqVendor, ServiceRequest, Vendor,
} from "../types";
import { accountAssignmentFor, poTotals, SCORING_WEIGHTS } from "../rules";
import { addDaysYmd, fmtDate, round2 } from "../format";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const MODELS: Record<string, { model: string; spec: string }[]> = {
  "27-inch monitor": [
    { model: "Dell P2725H", spec: "27-inch IPS, 1920 × 1080, USB-C, height-adjustable stand" },
    { model: "LG 27BR650B", spec: "27-inch IPS, 1920 × 1080, USB-C 65 W, height-adjustable stand" },
    { model: "HP E27 G5", spec: "27-inch IPS, 1920 × 1080, height-adjustable stand" },
    { model: "Philips 27E1N5600", spec: "27-inch IPS, 2560 × 1440, USB-C 65 W" },
  ],
  "24-inch monitor": [
    { model: "Dell P2425H", spec: "24-inch IPS, 1920 × 1080, height-adjustable stand" },
    { model: "HP E24 G5", spec: "24-inch IPS, 1920 × 1080, height-adjustable stand" },
    { model: "Lenovo ThinkVision T24i-30", spec: "23.8-inch IPS, 1920 × 1080, USB hub" },
  ],
  "14-inch laptop": [
    { model: "Lenovo ThinkPad T14 Gen 5", spec: "Intel Core Ultra 5, 16 GB RAM, 512 GB SSD, 14-inch WUXGA" },
    { model: "Dell Latitude 5450", spec: "Intel Core Ultra 5, 16 GB RAM, 512 GB SSD, 14-inch FHD+" },
    { model: "HP EliteBook 640 G11", spec: "Intel Core Ultra 5, 16 GB RAM, 512 GB SSD, 14-inch WUXGA" },
  ],
  "16-inch laptop": [
    { model: "Lenovo ThinkPad P16s Gen 3", spec: "Intel Core Ultra 7, 32 GB RAM, 1 TB SSD, 16-inch WQUXGA" },
    { model: "Dell Precision 3591", spec: "Intel Core Ultra 7, 32 GB RAM, 1 TB SSD, 15.6-inch FHD" },
  ],
  "Wireless mouse": [
    { model: "Logitech M720 Triathlon", spec: "Multi-device wireless mouse, Bluetooth and USB receiver" },
    { model: "Logitech Lift Vertical", spec: "Ergonomic vertical wireless mouse, right-handed, silent clicks" },
    { model: "Microsoft Bluetooth Ergonomic Mouse", spec: "Bluetooth ergonomic mouse" },
  ],
  "Wireless keyboard": [
    { model: "Logitech K650 Signature", spec: "Full-size wireless keyboard, quiet keys" },
    { model: "Microsoft Bluetooth Keyboard", spec: "Compact Bluetooth keyboard" },
  ],
  "Wireless headset": [
    { model: "Jabra Evolve2 55", spec: "Stereo wireless headset, noise-cancelling mic, USB-A dongle" },
    { model: "Poly Voyager Focus 2", spec: "Stereo Bluetooth headset, ANC, charging stand" },
  ],
  "USB-C docking station": [
    { model: "Dell WD19S", spec: "USB-C dock, 130 W, 2 × DisplayPort, HDMI, Gigabit Ethernet" },
    { model: "Lenovo ThinkPad Universal USB-C Dock", spec: "USB-C dock, 90 W, 2 × DisplayPort, HDMI" },
    { model: "HP USB-C Dock G5", spec: "USB-C dock, 100 W, 2 × DisplayPort, HDMI" },
  ],
  "Webcam (1080p)": [
    { model: "Logitech Brio 300", spec: "1080p webcam, privacy shutter, USB-C" },
    { model: "Microsoft Modern Webcam", spec: "1080p webcam, HDR, privacy shutter" },
  ],
};

function modelsFor(hardwareType: string) {
  return MODELS[hardwareType] ?? [{ model: `${hardwareType} (standard)`, spec: hardwareType }];
}

const priorityScore = (p: number) => Math.max(40, 100 - (p - 1) * 15);

export interface RawQuote {
  vendorId: string;
  vendorName: string;
  optionLabel: string;
  model: string;
  specification: string;
  unitPrice: number;
  leadTimeDays: number;
  warrantyYears: number;
  validUntil: string;
  stock: number;
  quotationRef: string;
  attachmentName: string;
  scoreSpecFit: number;
  scoreTerms: number;
  afterReminder: boolean;
}

/** Simulated vendor reply: 1 or 2 options per vendor. */
export function generateVendorQuotes(sr: ServiceRequest, vendor: Vendor, quotedOn: string): RawQuote[] {
  const h = hash(sr.requestId + vendor.vendorId);
  const models = modelsFor(sr.hardwareType);
  const count = h % 3 === 0 ? 2 : 1;
  const prefix = vendor.vendorName.split(/\s+/)[0]!.slice(0, 2).toUpperCase();
  const ref = `Q-${prefix}-${1000 + (h % 9000)}`;
  const out: RawQuote[] = [];
  for (let i = 0; i < count; i++) {
    const m = models[(h + i) % models.length]!;
    const factor = 0.86 + ((h >> (i + 2)) % 25) / 100; // 0.86 .. 1.10
    out.push({
      vendorId: vendor.vendorId,
      vendorName: vendor.vendorName,
      optionLabel: count > 1 ? `Option ${String.fromCharCode(65 + i)}` : "",
      model: m.model,
      specification: m.spec,
      unitPrice: round2(Math.round(sr.placeholderUnitPrice * factor)),
      leadTimeDays: 3 + ((h >> (i + 4)) % 16),
      warrantyYears: 1 + ((h >> (i + 6)) % 3),
      validUntil: addDaysYmd(quotedOn.slice(0, 10), 10 + ((h >> (i + 8)) % 25)),
      stock: Math.max(1, sr.quantity - 1 + ((h >> (i + 3)) % 15)),
      quotationRef: ref,
      attachmentName: `${ref}.pdf`,
      scoreSpecFit: 65 + ((h >> (i + 5)) % 31),
      scoreTerms: 50 + ((h >> (i + 7)) % 41),
      afterReminder: false,
    });
  }
  return out;
}

/** AI scoring: % per criterion, weighted total, factual flags only (no recommendation). */
export function scoreQuotes(
  sr: ServiceRequest,
  rfqId: string,
  quotes: RawQuote[],
  priorityOf: (vendorId: string) => number,
  scoredOn: string,
): QuoteOption[] {
  if (quotes.length === 0) return [];
  const minPrice = Math.min(...quotes.map((q) => q.unitPrice));
  const minLead = Math.min(...quotes.map((q) => q.leadTimeDays));
  const num = sr.requestId.replace(/\D/g, "");
  return quotes.map((q, i) => {
    const s = {
      scorePrice: Math.round((100 * minPrice) / q.unitPrice),
      scoreLeadTime: Math.max(30, Math.round(100 - (q.leadTimeDays - minLead) * 4)),
      scoreSpecFit: q.scoreSpecFit,
      scoreWarranty: Math.min(100, Math.round((q.warrantyYears / 3) * 100)),
      scoreVendorPriority: priorityScore(priorityOf(q.vendorId)),
      scoreTerms: q.scoreTerms,
    };
    const score = Math.round(
      SCORING_WEIGHTS.reduce((acc, w) => acc + (s[w.key] * w.weight) / 100, 0),
    );
    return {
      optionId: `OPT-${num}-${i + 1}`,
      rfqId,
      vendorId: q.vendorId,
      vendorName: q.vendorName,
      optionNumber: i + 1,
      optionLabel: q.optionLabel,
      model: q.model,
      specification: q.specification,
      unitPrice: q.unitPrice,
      currency: "MYR",
      vsPlaceholderPercent: Math.round(((q.unitPrice - sr.placeholderUnitPrice) / sr.placeholderUnitPrice) * 100),
      leadTimeDays: q.leadTimeDays,
      warrantyYears: q.warrantyYears,
      validUntil: q.validUntil,
      stock: q.stock,
      quotationRef: q.quotationRef,
      attachmentName: q.attachmentName,
      score,
      ...s,
      flags: computeFlags(sr, q, scoredOn).join(", "),
    };
  });
}

export function computeFlags(
  sr: ServiceRequest,
  q: { unitPrice: number; leadTimeDays: number; validUntil: string; stock: number; afterReminder: boolean },
  fromDate: string,
): string[] {
  const flags: string[] = [];
  if (q.unitPrice > sr.placeholderUnitPrice) flags.push("Over placeholder");
  const arrives = addDaysYmd(fromDate.slice(0, 10), q.leadTimeDays);
  if (sr.neededBy && arrives > sr.neededBy) flags.push(`Arrives after ${fmtDate(sr.neededBy).replace(/ \d{4}$/, "")}`);
  if (sr.neededBy && q.validUntil < sr.neededBy) flags.push("Quote expires before needed-by");
  if (q.stock < sr.quantity) flags.push("Not enough stock");
  if (q.afterReminder) flags.push("Received after reminder");
  return flags;
}

/** AI review of a submitted request (call A simulation). */
export function generateAiReview(sr: ServiceRequest, opts: { recentAverage?: number; hodIsRequesterHod: boolean }) {
  const passed: string[] = [];
  const notes: string[] = [];
  passed.push(`Cost centre ${sr.costCentre} matches ${sr.departmentName}.`);
  if (opts.hodIsRequesterHod) passed.push(`${sr.hodName} is the requester's HOD.`);
  else notes.push(`Approver: ${sr.hodName} is not recorded as the requester's HOD.`);
  const emails = sr.requestedFor.split(",").map((s) => s.trim()).filter(Boolean);
  if (emails.length === sr.quantity) passed.push(`Quantity matches the ${emails.length} people it is requested for.`);
  else notes.push(`Quantity: ${sr.quantity} items requested for ${emails.length} ${emails.length === 1 ? "person" : "people"}.`);
  if (opts.recentAverage && sr.placeholderUnitPrice > opts.recentAverage * 1.1) {
    const pct = Math.round(((sr.placeholderUnitPrice - opts.recentAverage) / opts.recentAverage) * 100);
    notes.push(`Price: the RM ${sr.placeholderUnitPrice} placeholder is about ${pct}% above the recent average for this item (about RM ${opts.recentAverage}).`);
  }
  if (sr.justification.trim().length < 40) notes.push("Justification is short. Consider asking for more detail.");
  const suggestion =
    notes.length === 0
      ? "No issues found. The request looks ready to approve."
      : "Check the notes above before approving, or return the request and ask the requester to clarify.";
  return {
    aiFieldsChecked: 11,
    aiFieldsComplete: true,
    aiIssueCount: notes.length,
    aiChecksPassed: passed.join("\n"),
    aiNotes: notes.join("\n"),
    aiSuggestion: suggestion,
  };
}

/**
 * The AI review node's verdict (spec 02, 3.3): PASSED unless there is a blocking anomaly.
 * Quantity vs recipients and the wrong approver are blocking; other notes are not.
 */
export function generateAiDecision(sr: ServiceRequest, opts: { recentAverage?: number; hodIsRequesterHod: boolean }) {
  const blocking: string[] = [];
  const other: string[] = [];
  const emails = sr.requestedFor.split(",").map((s) => s.trim()).filter(Boolean);
  if (emails.length !== sr.quantity) {
    blocking.push(`You asked for ${sr.quantity} × ${sr.hardwareType} for ${emails.length} ${emails.length === 1 ? "person" : "people"}. Please request one per person, or explain why you need a different number.`);
  }
  if (!opts.hodIsRequesterHod) blocking.push(`${sr.hodName} is not recorded as your head of department. Please choose your own HOD as the approver.`);
  if (opts.recentAverage && sr.placeholderUnitPrice > opts.recentAverage * 1.1) {
    const pct = Math.round(((sr.placeholderUnitPrice - opts.recentAverage) / opts.recentAverage) * 100);
    other.push(`The RM ${sr.placeholderUnitPrice} unit price is about ${pct}% above the recent average for this item (about RM ${opts.recentAverage}); please check the estimate.`);
  }
  if (sr.justification.trim().length < 40) other.push("The justification is short. Please explain the business need in more detail.");
  const all = [...blocking, ...other];
  const list = all.length === 1 ? all[0]! : all.map((x, i) => `${i + 1}) ${x}`).join(" ");
  const aiDecision = blocking.length ? ("RETURN" as const) : ("PASSED" as const);
  const aiComment =
    all.length === 0 ? "No anomalies found. The request is complete and consistent with procurement requirements."
    : aiDecision === "PASSED" ? `Passed with notes: ${list}`
    : list;
  return { aiReviewStatus: true, aiDecision, aiComment };
}

/** AI-drafted PO from the chosen quote option (PO_DRAFTED simulation). */
export function draftPo(
  poId: string,
  sr: ServiceRequest,
  opt: QuoteOption,
  vendor: Vendor,
  hw: HardwareCatalogue | undefined,
  company: CompanyReference | undefined,
  draftedAt: string,
): PurchaseOrder {
  const t = poTotals(sr.quantity, opt.unitPrice);
  const acct = accountAssignmentFor(opt.unitPrice);
  const checks = [
    "Price and quantity match the quote",
    `Quote valid until ${fmtDate(opt.validUntil)}`,
    acct === "ASSET" ? "Asset: unit price RM 1,000 or more" : "Cost centre: unit price under RM 1,000",
    `Material code matched from "${sr.hardwareType}"`,
  ];
  return {
    poId,
    requestId: sr.requestId,
    status: "DRAFTED",
    poType: "ZIT",
    companyCode: company?.companyCode ?? "GB01",
    purchasingGroup: "002",
    vendorId: vendor.vendorId,
    vendorName: vendor.vendorName,
    vendorEmail: vendor.vendorEmail,
    plant: company?.defaultPlant ?? "KL01",
    accountAssignment: acct,
    costCentre: sr.costCentre,
    materialCode: hw?.materialCode ?? "",
    quantity: sr.quantity,
    unitPrice: opt.unitPrice,
    itemDetails: `${opt.model}${opt.specification ? ", " + opt.specification : ""}, ${opt.warrantyYears}-year warranty`,
    deliveryAddress: sr.deliveryAddress,
    neededBy: sr.neededBy,
    justification: sr.justification,
    ...t,
    quotationRef: opt.quotationRef,
    quotationValidUntil: opt.validUntil,
    attachmentName: opt.attachmentName,
    aiChecks: checks.join("\n"),
    draftedAt,
    approvedBy: "",
    approvedAt: "",
    pdfPath: "",
    itpComment: "",
    itpCommentBy: "",
    itpCommentAt: "",
    hodComment: "",
    hodRevisedAt: "",
    hodChangedFields: "",
    beforeHod: null,
    cancelComment: "",
    editedFields: "",
  };
}

export function rfqVendorFrom(rfqId: string, v: Vendor): RfqVendor {
  return {
    rfqId,
    vendorId: v.vendorId,
    vendorName: v.vendorName,
    vendorEmail: v.vendorEmail,
    status: "WAITING",
    receivedAt: "",
    attachmentName: "",
    attachmentUrl: "",
    optionCount: 0,
    remindersSent: 0,
    afterReminder: false,
  };
}
