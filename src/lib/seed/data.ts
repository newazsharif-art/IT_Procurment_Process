/**
 * Seed data: people, reference data and service requests in every status, so every
 * screen has content on first load. Dates are relative to the demo day, 15 Dec 2026.
 * All emails use .example domains.
 */
import type {
  Activity, ActorType, CompanyReference, HardwareCatalogue, OpusTask, Person, PurchaseOrder, QuoteOption, Rfq,
  RfqVendor, ServiceRequest, TaskType, Vendor, VendorCategory, VendorChoice, SrStatus,
} from "../types";
import { draftPo, generateAiReview, generateVendorQuotes, rfqVendorFrom, scoreQuotes, type RawQuote } from "../opus/generators";
import { estimate } from "../rules";
import { approvedSrJson, poRevisedJson, poSentToHodJson, srCaseFields } from "../opus/fields";
import { rfqEmailHtml } from "../html";

const t = (s: string) => `${s.replace(" ", "T")}:00+08:00`;

export const PEOPLE: Person[] = [
  { email: "aisyah.rahman@company.example", name: "Aisyah Rahman", role: "requester", department: "Information Technology", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1100" },
  { email: "daniel.lim@company.example", name: "Daniel Lim", role: "hod", department: "Information Technology", hodEmail: "", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1000" },
  { email: "priya.nair@company.example", name: "Priya Nair", role: "itp", department: "IT Procurement", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1500" },
  { email: "rajesh.kumar@company.example", name: "Rajesh Kumar", role: "STAFF", department: "Digital Transformation", hodEmail: "", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "DT-2000" },
  { email: "farid.hassan@company.example", name: "Farid Hassan", role: "STAFF", department: "IT Service Desk", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1300" },
  { email: "wei.tan@company.example", name: "Wei Tan", role: "STAFF", department: "Information Technology", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1100" },
  { email: "arjun.menon@company.example", name: "Arjun Menon", role: "STAFF", department: "Information Technology", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1100" },
  { email: "mei.ling@company.example", name: "Mei Ling", role: "STAFF", department: "Information Technology", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1100" },
  { email: "hafiz.ismail@company.example", name: "Hafiz Ismail", role: "STAFF", department: "Information Technology", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1100" },
  { email: "nurul.huda@company.example", name: "Nurul Huda", role: "STAFF", department: "Information Technology", hodEmail: "daniel.lim@company.example", country: "Malaysia", businessUnit: "GB", companyName: "Gamuda Berhad", costCentre: "IT-1100" },
];

export const HARDWARE: HardwareCatalogue[] = [
  { hardwareType: "27-inch monitor", category: "Monitors", placeholderUnitPrice: 900, materialCode: "MON-27-STD" },
  { hardwareType: "24-inch monitor", category: "Monitors", placeholderUnitPrice: 650, materialCode: "MON-24-STD" },
  { hardwareType: "14-inch laptop", category: "Laptops", placeholderUnitPrice: 4800, materialCode: "LAP-14-STD" },
  { hardwareType: "16-inch laptop", category: "Laptops", placeholderUnitPrice: 7200, materialCode: "LAP-16-PRO" },
  { hardwareType: "USB-C docking station", category: "Peripherals", placeholderUnitPrice: 750, materialCode: "PER-DOCK-UC" },
  { hardwareType: "Wireless mouse", category: "Peripherals", placeholderUnitPrice: 60, materialCode: "PER-MSE-WL" },
  { hardwareType: "Wireless keyboard", category: "Peripherals", placeholderUnitPrice: 120, materialCode: "PER-KBD-WL" },
  { hardwareType: "Wireless headset", category: "Peripherals", placeholderUnitPrice: 300, materialCode: "PER-HDS-WL" },
  { hardwareType: "Webcam (1080p)", category: "Peripherals", placeholderUnitPrice: 250, materialCode: "PER-CAM-HD" },
];

export const VENDORS: Vendor[] = [
  { vendorId: "V-100234", vendorName: "Northwind Tech Supplies", vendorEmail: "sales@northwind.example", registered: true },
  { vendorId: "V-100311", vendorName: "Meridian Computer Sdn Bhd", vendorEmail: "quotes@meridian.example", registered: true },
  { vendorId: "V-100478", vendorName: "Kinta IT Solutions", vendorEmail: "rfq@kinta.example", registered: true },
  { vendorId: "V-100512", vendorName: "Selangor Digital Trading", vendorEmail: "sales@selangordigital.example", registered: true },
  { vendorId: "V-100590", vendorName: "Penang Office Systems", vendorEmail: "quotes@penangoffice.example", registered: true },
];

const CATEGORY_ORDER: Record<string, string[]> = {
  Monitors: ["V-100234", "V-100311", "V-100478", "V-100512"],
  Laptops: ["V-100478", "V-100234", "V-100311", "V-100512", "V-100590"],
  Peripherals: ["V-100311", "V-100234", "V-100478", "V-100590"],
};

export const VENDOR_CATEGORIES: VendorCategory[] = Object.entries(CATEGORY_ORDER).flatMap(([category, ids]) =>
  ids.map((vendorId, i) => ({ category, vendorId, priority: i + 1 })),
);

export const COMPANIES: CompanyReference[] = [
  { companyName: "Gamuda Berhad", businessUnit: "GB", companyCode: "GB01", defaultPlant: "KL01" },
  { companyName: "Gamuda Land", businessUnit: "GL", companyCode: "GL01", defaultPlant: "KL02" },
  { companyName: "Gamuda Engineering", businessUnit: "GE", companyCode: "GE01", defaultPlant: "KL03" },
];

export const COUNTRIES = ["Malaysia", "Singapore", "Australia", "Taiwan"];
export const DEPARTMENTS = ["Information Technology", "IT Service Desk", "IT Procurement", "Digital Transformation", "Finance", "Human Resources"];
export const REQUEST_TYPES = ["Request new asset"];

/* ------------------------------------------------------------------ */

const person = (email: string) => PEOPLE.find((p) => p.email === email)!;
const hw = (type: string) => HARDWARE.find((h) => h.hardwareType === type)!;
const vendor = (id: string) => VENDORS.find((v) => v.vendorId === id)!;
const TEAM5 = ["aisyah.rahman", "wei.tan", "arjun.menon", "mei.ling", "hafiz.ismail"].map((x) => `${x}@company.example`);

function sr(p: Partial<ServiceRequest> & { requestId: string; status: SrStatus; hardwareType: string; quantity: number }, requesterEmail = "aisyah.rahman@company.example"): ServiceRequest {
  const r = person(requesterEmail);
  const h = hw(p.hardwareType);
  const base: ServiceRequest = {
    requestId: p.requestId,
    status: p.status,
    revisionRound: 0,
    requesterName: r.name,
    requesterEmail: r.email,
    country: r.country,
    businessUnit: r.businessUnit,
    companyName: r.companyName,
    departmentName: r.department,
    costCentre: r.costCentre,
    requestType: "Request new asset",
    hardwareType: h.hardwareType,
    placeholderUnitPrice: h.placeholderUnitPrice,
    currency: "MYR",
    quantity: p.quantity,
    estimatedTotal: estimate(p.quantity, h.placeholderUnitPrice),
    requestedFor: r.email,
    description: "",
    deliveryAddress: "Head office, Level 5, IT Infrastructure team",
    neededBy: "2027-01-15",
    hodName: "Daniel Lim",
    hodEmail: "daniel.lim@company.example",
    justification: "",
    createdAt: "",
    submittedAt: "",
    updatedAt: "",
    aiFieldsChecked: 0,
    aiIssueCount: 0,
    aiFieldsComplete: false,
    aiChecksPassed: "",
    aiNotes: "",
    aiSuggestion: "",
    aiReviewedAt: "",
    opusCaseId: p.status === "DRAFT" ? "" : `case-${p.requestId.slice(3)}`,
    openTaskId: "",
    openTaskType: "",
    taskCreatedAt: "",
    previousVersion: null,
    changedFields: "",
  };
  const out = { ...base, ...p };
  if (!out.createdAt) out.createdAt = out.submittedAt;
  out.updatedAt = out.updatedAt || out.submittedAt || out.createdAt;
  out.estimatedTotal = estimate(out.quantity, out.placeholderUnitPrice);
  if (out.submittedAt && !out.aiReviewedAt && out.status !== "AI_REVIEW") {
    Object.assign(out, generateAiReview(out, { hodIsRequesterHod: true }), {
      aiReviewedAt: new Date(new Date(out.submittedAt).getTime() + 5 * 60_000).toISOString(),
    });
  }
  return out;
}

function task(id: string, type: TaskType, at: string) {
  return { openTaskId: id, openTaskType: type, taskCreatedAt: t(at) };
}

/* ------------------------------------------------------------------ */

export interface SeedBundle {
  srs: ServiceRequest[];
  activities: Activity[]; // oldest first
  rfqs: Rfq[];
  rfqVendors: RfqVendor[];
  options: QuoteOption[];
  choices: VendorChoice[];
  pos: PurchaseOrder[];
  /** Open off-platform tasks (specs 02 to 09), with simulated sim:// callbacks */
  opusTasks: OpusTask[];
  seq: { sr: number; po: number; rfq: number };
}

/**
 * A seeded off-platform task, as Opus would have dispatched it: HOD approval round 1 (spec 02) for
 * WITH_HOD round 1; requester revision (spec 03) for RETURNED, whose input is the HOD's Response JSON;
 * HOD approval round 2 (spec 04) for WITH_HOD round 2, whose input is the revision's Response JSON;
 * vendor selection (spec 05) for SELECT_VENDORS, whose input is the approving round's Response JSON
 * with the Email RFQ Generator's emailDraft and category; vendor choice (spec 06) for SCORES_READY,
 * whose input is the scored options of the SR's RFQ; PO first review (spec 07) for PO_FIRST_REVIEW,
 * whose input is the drafted PO; PO revision (spec 08) for PO_WITH_HOD, whose input is the first
 * review's Response JSON (Send to HOD); PO second review (spec 09) for PO_SECOND_REVIEW, whose input is
 * the HOD revision's Response JSON.
 */
function seedTask(s: ServiceRequest, rfqs: Rfq[], options: QuoteOption[], pos: PurchaseOrder[]): OpusTask {
  if (s.status === "PO_SECOND_REVIEW") {
    const po = pos.find((p) => p.requestId === s.requestId)!;
    const reviewer = PEOPLE.find((p) => p.name === po.itpCommentBy);
    return {
      requestId: s.requestId, executionId: s.openTaskId, taskType: "PO_SECOND_REVIEW", revisionRound: s.revisionRound,
      callbackUrl: `sim://callback/${s.openTaskId}`, callbackToken: `seed-${s.openTaskId}`, callbackTokenHeader: "X-Opus-Callback-Token",
      srInput: JSON.stringify(poRevisedJson(po, reviewer?.email ?? "", { name: s.hodName, email: s.hodEmail })), receivedAt: s.taskCreatedAt,
    };
  }
  if (s.status === "PO_WITH_HOD") {
    const po = pos.find((p) => p.requestId === s.requestId)!;
    const reviewer = PEOPLE.find((p) => p.name === po.itpCommentBy);
    return {
      requestId: s.requestId, executionId: s.openTaskId, taskType: "PO_HOD_REVISION", revisionRound: s.revisionRound,
      callbackUrl: `sim://callback/${s.openTaskId}`, callbackToken: `seed-${s.openTaskId}`, callbackTokenHeader: "X-Opus-Callback-Token",
      srInput: JSON.stringify(poSentToHodJson(po, reviewer?.email ?? "")), receivedAt: s.taskCreatedAt,
    };
  }
  if (s.status === "PO_FIRST_REVIEW") {
    const po = pos.find((p) => p.requestId === s.requestId)!;
    return {
      requestId: s.requestId, executionId: s.openTaskId, taskType: "PO_FIRST_REVIEW", revisionRound: s.revisionRound,
      callbackUrl: `sim://callback/${s.openTaskId}`, callbackToken: `seed-${s.openTaskId}`, callbackTokenHeader: "X-Opus-Callback-Token",
      srInput: JSON.stringify({ requestId: s.requestId, purchaseOrder: po }), receivedAt: s.taskCreatedAt,
    };
  }
  if (s.status === "SCORES_READY") {
    const rfq = rfqs.find((r) => r.requestId === s.requestId)!;
    const input = { requestId: s.requestId, rfqId: rfq.rfqId, scoredAt: rfq.scoredAt, options: options.filter((o) => o.rfqId === rfq.rfqId) };
    return {
      requestId: s.requestId, executionId: s.openTaskId, taskType: "VENDOR_CHOICE", revisionRound: s.revisionRound,
      callbackUrl: `sim://callback/${s.openTaskId}`, callbackToken: `seed-${s.openTaskId}`, callbackTokenHeader: "X-Opus-Callback-Token",
      srInput: JSON.stringify(input), receivedAt: s.taskCreatedAt,
    };
  }
  if (s.status === "SELECT_VENDORS") {
    const srJson = { ...approvedSrJson(s), emailDraft: rfqEmailHtml(s), category: hw(s.hardwareType).category };
    return {
      requestId: s.requestId, executionId: s.openTaskId, taskType: "VENDOR_SELECTION", revisionRound: s.revisionRound,
      callbackUrl: `sim://callback/${s.openTaskId}`, callbackToken: `seed-${s.openTaskId}`, callbackTokenHeader: "X-Opus-Callback-Token",
      srInput: JSON.stringify(srJson), receivedAt: s.taskCreatedAt,
    };
  }
  const srJson: Record<string, unknown> = { ...srCaseFields(s), aiReviewStatus: s.aiReviewStatus, aiDecision: s.aiDecision, aiComment: s.aiComment };
  const revision = s.status === "RETURNED";
  const round2 = s.revisionRound >= 1;
  if (revision || round2) Object.assign(srJson, { hodReviewStatus: false, commentToRequestorR1: s.lastReturnComment ?? "" });
  if (round2) Object.assign(srJson, { status: "RESUBMITTED", revisionRound: 1, changedFields: s.changedFields ?? "", resubmittedAt: s.resubmittedAt ?? "" });
  return {
    requestId: s.requestId, executionId: s.openTaskId, taskType: revision ? "REQUESTER_REVISION" : "HOD_SR_REVIEW", revisionRound: round2 ? 1 : 0,
    callbackUrl: `sim://callback/${s.openTaskId}`, callbackToken: `seed-${s.openTaskId}`, callbackTokenHeader: "X-Opus-Callback-Token",
    srInput: JSON.stringify(srJson), receivedAt: s.taskCreatedAt,
  };
}

export function buildSeed(): SeedBundle {
  const srs: ServiceRequest[] = [];
  const activities: Activity[] = [];
  const rfqs: Rfq[] = [];
  const rfqVendors: RfqVendor[] = [];
  const options: QuoteOption[] = [];
  const choices: VendorChoice[] = [];
  const pos: PurchaseOrder[] = [];

  const act = (requestId: string, at: string, actorName: string, actorType: ActorType, action: string, comment = "", internal = false) =>
    activities.push({ requestId, at: t(at), actorName, actorType, action, comment, ...(internal ? { internal: true } : {}) });

  /** Standard front half of the timeline: submitted, AI check, HOD task, HOD approval. */
  const front = (s: ServiceRequest, sub: string, approvedAt?: string, approveComment = "") => {
    act(s.requestId, sub, s.requesterName, "PERSON", "Request submitted");
    const aiAt = sub.slice(0, 11) + addMin(sub.slice(11), 5);
    act(s.requestId, aiAt, "AI agent", "AI_AGENT", "AI agent check complete",
      `${s.aiFieldsChecked || 11} fields checked · ${s.aiIssueCount ? `${s.aiIssueCount} note${s.aiIssueCount > 1 ? "s" : ""}` : "no issues"}`);
    act(s.requestId, aiAt, "Opus", "OPUS", "Sent to Daniel Lim for review", "Round 1 of 2");
    if (approvedAt) {
      act(s.requestId, approvedAt, "Daniel Lim", "PERSON", "Approved by Daniel Lim", approveComment);
      act(s.requestId, approvedAt, "Opus", "OPUS", "Sent to IT Procurement to select vendors");
    }
  };

  /** RFQ with received replies; returns the raw quotes. */
  const rfq = (s: ServiceRequest, sentAt: string, deadline: string, reminder: string, vendorIds: string[], replies: Record<string, string>, opts: { closedAt?: string; closeReason?: Rfq["closeReason"]; afterReminder?: string[]; remindersSent?: string[] } = {}) => {
    const rfqId = `RFQ-${s.requestId.slice(3)}-1`;
    const subject = `[${s.requestId}] RFQ – ${s.hardwareType} × ${s.quantity}`;
    rfqs.push({
      rfqId, requestId: s.requestId, quoteDeadline: t(deadline), reminderAt: t(reminder), sentAt: t(sentAt),
      closedAt: opts.closedAt ? t(opts.closedAt) : "", closeReason: opts.closeReason ?? "", emailSubject: subject,
      emailBody: "Please quote and include: unit price and currency, quote validity, stock available, delivery lead time, warranty and the full specification. Keep the subject line when you reply.",
      selectedBy: "Priya Nair", scoredAt: "",
    });
    const raw: RawQuote[] = [];
    for (const vid of vendorIds) {
      const v = vendor(vid);
      const rv = rfqVendorFrom(rfqId, v);
      if (opts.remindersSent?.includes(vid)) rv.remindersSent = 1;
      const rec = replies[vid];
      if (rec) {
        const q = generateVendorQuotes(s, v, t(rec)).map((x) => ({ ...x, afterReminder: !!opts.afterReminder?.includes(vid) }));
        raw.push(...q);
        Object.assign(rv, { status: "RECEIVED", receivedAt: t(rec), attachmentName: q[0]!.attachmentName, attachmentUrl: "", optionCount: q.length, afterReminder: !!opts.afterReminder?.includes(vid) });
      }
      rfqVendors.push(rv);
    }
    return { rfqId, raw };
  };

  const prioOf = (s: ServiceRequest) => (vid: string) => {
    const order = CATEGORY_ORDER[hw(s.hardwareType).category] ?? [];
    const i = order.indexOf(vid);
    return i < 0 ? 9 : i + 1;
  };

  const scored = (s: ServiceRequest, rfqId: string, raw: RawQuote[], scoredAt: string) => {
    const o = scoreQuotes(s, rfqId, raw, prioOf(s), t(scoredAt));
    options.push(...o);
    rfqs.find((r) => r.rfqId === rfqId)!.scoredAt = t(scoredAt);
    return o;
  };

  const cheapest = (o: QuoteOption[]) => [...o].sort((a, b) => a.unitPrice - b.unitPrice)[0]!;

  /* ---------------- SR-1019 · cancelled after two returns ---------------- */
  {
    const s = sr({
      requestId: "SR-1019", status: "CANCELLED", hardwareType: "Webcam (1080p)", quantity: 10, revisionRound: 1,
      requestedFor: TEAM5.join(", "), submittedAt: t("2026-11-20 09:15"), neededBy: "2026-12-05",
      justification: "Webcams for the team's video calls with site offices.",
      lastReturnBy: "Daniel Lim", lastReturnAt: t("2026-11-30 16:00"),
      lastReturnComment: "Most of the team's laptops already have built-in 1080p cameras. Cancelling this request.",
      updatedAt: t("2026-11-30 16:00"),
    });
    srs.push(s);
    front(s, "2026-11-20 09:15");
    act(s.requestId, "2026-11-21 11:30", "Daniel Lim", "PERSON", "Returned by Daniel Lim", "Ten webcams for a team of five? Please explain why the built-in cameras aren't enough.");
    act(s.requestId, "2026-11-24 09:05", "Aisyah Rahman", "PERSON", "Request resubmitted", "Round 2 of 2 · changed: justification");
    act(s.requestId, "2026-11-24 09:05", "Opus", "OPUS", "Sent to Daniel Lim for review", "Round 2 of 2 · final");
    act(s.requestId, "2026-11-30 16:00", "Daniel Lim", "PERSON", "Returned again by Daniel Lim · request cancelled", s.lastReturnComment);
    act(s.requestId, "2026-11-30 16:00", "Opus", "OPUS", "Request cancelled", "Returned twice by the HOD");
  }

  /* ---------------- SR-1024 · completed (PO-DEMO-0036) ---------------- */
  const completed = (id: string, type: string, qty: number, sub: string, appr: string, sent: string, replies: Record<string, string>, closed: string, chosen: string, drafted: string, approved: string, poId: string, extra: Partial<ServiceRequest>) => {
    const s = sr({ requestId: id, status: "COMPLETED", hardwareType: type, quantity: qty, submittedAt: t(sub), hodApprovedAt: t(appr), updatedAt: t(approved), ...extra });
    srs.push(s);
    front(s, sub, appr);
    const vids = CATEGORY_ORDER[hw(type).category]!.slice(0, 3);
    act(id, sent, "Priya Nair", "PERSON", "Vendors selected", `${vids.length} registered vendors`);
    act(id, sent, "Opus", "OPUS", `RFQ emailed to ${vids.length} vendors`, vids.map((v) => vendor(v).vendorName).join(", "));
    const { rfqId, raw } = rfq(s, sent, closed, sent, vids, replies, { closedAt: closed, closeReason: "ALL_REPLIED" });
    act(id, closed, "Opus", "OPUS", "RFQ closed · all vendors replied");
    const o = scored(s, rfqId, raw, closed);
    act(id, closed, "AI agent", "AI_AGENT", `Quotations scored · ${o.length} options`);
    const pick = cheapest(o);
    choices.push({ requestId: id, optionId: pick.optionId, chosenBy: "Priya Nair", chosenAt: t(chosen) });
    act(id, chosen, "Priya Nair", "PERSON", `Vendor chosen · ${pick.vendorName}`, pick.optionLabel || pick.model);
    const po = draftPo(poId, s, pick, vendor(pick.vendorId), hw(type), COMPANIES[0], t(drafted));
    act(id, drafted, "AI agent", "AI_AGENT", `PO drafted · ${poId}`);
    po.status = "APPROVED";
    po.approvedBy = "Priya Nair";
    po.approvedAt = t(approved);
    pos.push(po);
    act(id, approved, "Priya Nair", "PERSON", `PO approved by Priya Nair · ${poId}`);
    act(id, approved, "Opus", "OPUS", "Request completed");
  };

  completed("SR-1024", "24-inch monitor", 4, "2026-11-24 10:00", "2026-11-25 09:30", "2026-11-25 15:00",
    { "V-100234": "2026-11-26 10:15", "V-100311": "2026-11-26 16:40", "V-100478": "2026-11-27 11:05" },
    "2026-11-27 11:05", "2026-11-28 10:20", "2026-11-28 10:25", "2026-12-02 11:20", "PO-DEMO-0036",
    { requestedFor: TEAM5.slice(1).join(", "), neededBy: "2026-12-18", justification: "Second screens for the four network engineers on the operations desk." });

  completed("SR-1028", "Wireless keyboard", 6, "2026-11-28 14:10", "2026-11-30 09:00", "2026-12-01 10:00",
    { "V-100311": "2026-12-01 15:30", "V-100234": "2026-12-02 09:45", "V-100478": "2026-12-03 10:10" },
    "2026-12-03 10:10", "2026-12-04 09:15", "2026-12-04 09:20", "2026-12-09 15:45", "PO-DEMO-0037",
    { requestedFor: [...TEAM5, "nurul.huda@company.example"].join(", "), neededBy: "2026-12-20", justification: "Replacement keyboards for the team's sit-stand desks. The current wired keyboards don't reach." });

  /* ---------------- SR-1031 · returned in round 1 ---------------- */
  {
    const s = sr({
      requestId: "SR-1031", status: "RETURNED", hardwareType: "Wireless mouse", quantity: 10,
      requestedFor: [...TEAM5, "nurul.huda@company.example"].join(", "),
      description: "Ergonomic, right-handed. A silent click is preferred for the open office.",
      neededBy: "2027-01-09", submittedAt: t("2026-12-11 09:20"),
      justification: "One wireless mouse for each team member, plus 4 spares. The current wired mice cannot reach the new sit-stand desks.",
      lastReturnBy: "Daniel Lim", lastReturnAt: t("2026-12-14 16:45"),
      lastReturnComment: "Ten mice for a team of six? Please request one per person, or explain why you need the spares.",
      ...task("sim-exec-1031", "REQUESTER_REVISION", "2026-12-14 16:45"),
      aiReviewedAt: t("2026-12-11 09:25"), aiReviewStatus: true, aiDecision: "RETURN",
      aiComment: "You asked for 10 × Wireless mouse for 6 people. Please request one per person, or explain why you need a different number.",
    });
    srs.push(s);
    front(s, "2026-12-11 09:20");
    act(s.requestId, "2026-12-14 16:45", "Daniel Lim", "PERSON", "Returned by Daniel Lim", s.lastReturnComment);
    act(s.requestId, "2026-12-14 16:45", "Opus", "OPUS", "Sent back to Aisyah Rahman to revise", "Round 2 of 2 is the last round");
  }

  /* ---------------- SR-1035 · PO second review (back from HOD) ---------------- */
  {
    const s = sr({
      requestId: "SR-1035", status: "PO_SECOND_REVIEW", hardwareType: "24-inch monitor", quantity: 2,
      requestedFor: "mei.ling@company.example, hafiz.ismail@company.example", submittedAt: t("2026-12-01 10:30"),
      hodApprovedAt: t("2026-12-02 09:10"), neededBy: "2027-01-08",
      justification: "Two second screens for the new database administrators joining in January.",
      ...task("task-e115", "PO_SECOND_REVIEW", "2026-12-14 10:15"),
    });
    srs.push(s);
    front(s, "2026-12-01 10:30", "2026-12-02 09:10");
    const vids = CATEGORY_ORDER.Monitors!.slice(0, 3);
    act(s.requestId, "2026-12-02 14:00", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-02 14:01", "Opus", "OPUS", "RFQ emailed to 3 vendors", vids.map((v) => vendor(v).vendorName).join(", "));
    const { rfqId, raw } = rfq(s, "2026-12-02 14:01", "2026-12-05 17:00", "2026-12-04 09:00", vids,
      { "V-100234": "2026-12-03 10:00", "V-100311": "2026-12-04 15:20", "V-100478": "2026-12-03 16:30" },
      { closedAt: "2026-12-04 15:20", closeReason: "ALL_REPLIED", afterReminder: ["V-100311"], remindersSent: ["V-100311"] });
    act(s.requestId, "2026-12-04 09:00", "Opus Scheduler", "OPUS_SCHEDULER", "Reminder sent to 1 vendor", "Meridian Computer Sdn Bhd");
    act(s.requestId, "2026-12-04 15:20", "Opus", "OPUS", "RFQ closed · all vendors replied");
    const o = scored(s, rfqId, raw, "2026-12-04 15:25");
    act(s.requestId, "2026-12-04 15:25", "AI agent", "AI_AGENT", `Quotations scored · ${o.length} options`);
    const pick = o.find((x) => x.vendorId === "V-100478") ?? cheapest(o);
    choices.push({ requestId: s.requestId, optionId: pick.optionId, chosenBy: "Priya Nair", chosenAt: t("2026-12-11 11:00") });
    act(s.requestId, "2026-12-11 11:00", "Priya Nair", "PERSON", `Vendor chosen · ${pick.vendorName}`, pick.optionLabel || pick.model);
    const po = draftPo("PO-DEMO-0039", { ...s, neededBy: "2026-12-24" }, pick, vendor(pick.vendorId), hw(s.hardwareType), COMPANIES[0], t("2026-12-11 11:04"));
    act(s.requestId, "2026-12-11 11:04", "AI agent", "AI_AGENT", "PO drafted · PO-DEMO-0039");
    Object.assign(po, {
      status: "SECOND_REVIEW", itpComment: "The quoted lead time is 14 days. Can the needed-by date move to 8 Jan?",
      itpCommentBy: "Priya Nair", itpCommentAt: t("2026-12-12 09:30"),
      hodComment: "Yes, 8 Jan is fine. The new joiners start on 12 Jan.", hodRevisedAt: t("2026-12-14 10:15"),
      hodChangedFields: "neededBy", neededBy: "2027-01-08",
      beforeHod: { deliveryAddress: po.deliveryAddress, neededBy: "2026-12-24", justification: po.justification },
    });
    pos.push(po);
    act(s.requestId, "2026-12-12 09:30", "Priya Nair", "PERSON", "PO sent to Daniel Lim for revision", po.itpComment);
    act(s.requestId, "2026-12-14 10:15", "Daniel Lim", "PERSON", "PO revised by Daniel Lim", `${po.hodComment} Changed: needed by`);
    act(s.requestId, "2026-12-14 10:15", "Opus", "OPUS", "PO sent to IT Procurement for second review");
  }

  /* ---------------- SR-1036 · PO with HOD (PO-DEMO-0041) ---------------- */
  {
    const s = sr({
      requestId: "SR-1036", status: "PO_WITH_HOD", hardwareType: "USB-C docking station", quantity: 6,
      requestedFor: [...TEAM5, "nurul.huda@company.example"].join(", "), submittedAt: t("2026-12-03 09:40"),
      hodApprovedAt: t("2026-12-03 15:00"), neededBy: "2027-01-05",
      justification: "Docking stations for the six laptops issued to the infrastructure team after the move.",
      ...task("task-c0d3", "PO_HOD_REVISION", "2026-12-15 09:10"),
    });
    srs.push(s);
    front(s, "2026-12-03 09:40", "2026-12-03 15:00");
    const vids = CATEGORY_ORDER.Peripherals!.slice(0, 3);
    act(s.requestId, "2026-12-04 10:00", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-04 10:01", "Opus", "OPUS", "RFQ emailed to 3 vendors", vids.map((v) => vendor(v).vendorName).join(", "));
    const { rfqId, raw } = rfq(s, "2026-12-04 10:01", "2026-12-07 17:00", "2026-12-06 09:00", vids,
      { "V-100311": "2026-12-04 16:00", "V-100234": "2026-12-05 11:20", "V-100478": "2026-12-07 12:40" },
      { closedAt: "2026-12-07 12:40", closeReason: "ALL_REPLIED", afterReminder: ["V-100478"], remindersSent: ["V-100478"] });
    act(s.requestId, "2026-12-06 09:00", "Opus Scheduler", "OPUS_SCHEDULER", "Reminder sent to 1 vendor", "Kinta IT Solutions");
    act(s.requestId, "2026-12-07 12:40", "Opus", "OPUS", "RFQ closed · all vendors replied");
    const o = scored(s, rfqId, raw, "2026-12-07 12:45");
    act(s.requestId, "2026-12-07 12:45", "AI agent", "AI_AGENT", `Quotations scored · ${o.length} options`);
    const pick = o.find((x) => x.vendorId === "V-100311") ?? cheapest(o);
    choices.push({ requestId: s.requestId, optionId: pick.optionId, chosenBy: "Priya Nair", chosenAt: t("2026-12-14 15:00") });
    act(s.requestId, "2026-12-14 15:00", "Priya Nair", "PERSON", `Vendor chosen · ${pick.vendorName}`, pick.optionLabel || pick.model);
    const po = draftPo("PO-DEMO-0041", s, pick, vendor(pick.vendorId), hw(s.hardwareType), COMPANIES[0], t("2026-12-14 15:04"));
    act(s.requestId, "2026-12-14 15:04", "AI agent", "AI_AGENT", "PO drafted · PO-DEMO-0041");
    Object.assign(po, {
      status: "WITH_HOD", itpComment: "The team moves to Site Office B on 22 Dec. Please confirm the delivery address.",
      itpCommentBy: "Priya Nair", itpCommentAt: t("2026-12-15 09:10"),
    });
    pos.push(po);
    act(s.requestId, "2026-12-15 09:10", "Priya Nair", "PERSON", "PO sent to Daniel Lim for revision", po.itpComment);
    act(s.requestId, "2026-12-15 09:10", "Opus", "OPUS", "Sent to Daniel Lim to revise the PO");
  }

  /* ---------------- SR-1037 · scores ready (spec example) ---------------- */
  {
    const s = sr({
      requestId: "SR-1037", status: "SCORES_READY", hardwareType: "27-inch monitor", quantity: 3,
      requestedFor: "wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example",
      submittedAt: t("2026-12-08 10:10"), hodApprovedAt: t("2026-12-09 09:00"), neededBy: "2026-12-30",
      justification: "Replacement screens for three engineers whose 22-inch monitors failed this month.",
      ...task("task-a412", "VENDOR_CHOICE", "2026-12-15 08:00"),
    });
    srs.push(s);
    front(s, "2026-12-08 10:10", "2026-12-09 09:00");
    act(s.requestId, "2026-12-10 11:00", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-10 11:01", "Opus", "OPUS", "RFQ emailed to 3 vendors", "Northwind Tech Supplies, Meridian Computer Sdn Bhd, Kinta IT Solutions");
    const rfqId = "RFQ-1037-1";
    rfqs.push({
      rfqId, requestId: s.requestId, quoteDeadline: t("2026-12-15 17:00"), reminderAt: t("2026-12-14 09:00"),
      sentAt: t("2026-12-10 11:01"), closedAt: t("2026-12-15 07:58"), closeReason: "ALL_REPLIED",
      emailSubject: "[SR-1037] RFQ – 27-inch monitor × 3",
      emailBody: "Please quote by 15 Dec 2026, 17:00 MYT, and include: unit price and currency, quote validity, stock available, delivery lead time, warranty and the full specification. Keep the subject line when you reply.",
      selectedBy: "Priya Nair", scoredAt: t("2026-12-15 08:00"),
    });
    const rv = (vid: string, rec: string, att: string, n: number, rem = 0, after = false): RfqVendor => ({
      ...rfqVendorFrom(rfqId, vendor(vid)), status: "RECEIVED", receivedAt: t(rec), attachmentName: att, optionCount: n, remindersSent: rem, afterReminder: after,
    });
    rfqVendors.push(
      rv("V-100234", "2026-12-11 14:20", "Q-NW-4471.pdf", 1),
      rv("V-100311", "2026-12-15 07:58", "Meridian-SR1037.xlsx", 2, 1, true),
      rv("V-100478", "2026-12-12 10:05", "KIT-Q-88213.pdf", 1),
    );
    act(s.requestId, "2026-12-14 09:00", "Opus Scheduler", "OPUS_SCHEDULER", "Reminder sent to 1 vendor", "Meridian Computer Sdn Bhd");
    act(s.requestId, "2026-12-15 07:58", "Opus", "OPUS", "RFQ closed · all vendors replied");
    const base = { rfqId, currency: "MYR" };
    options.push(
      { ...base, optionId: "OPT-1037-1", vendorId: "V-100478", vendorName: "Kinta IT Solutions", optionNumber: 1, optionLabel: "", model: "LG 27BR650B", specification: "27-inch IPS, 1920 × 1080, USB-C 65 W, height-adjustable stand", unitPrice: 880, vsPlaceholderPercent: -2, leadTimeDays: 18, warrantyYears: 3, validUntil: "2027-01-10", stock: 5, quotationRef: "KIT-Q-88213", attachmentName: "KIT-Q-88213.pdf", score: 78, scorePrice: 90, scoreLeadTime: 48, scoreSpecFit: 85, scoreWarranty: 100, scoreVendorPriority: 70, scoreTerms: 80, flags: "Arrives after 30 Dec" },
      { ...base, optionId: "OPT-1037-2", vendorId: "V-100311", vendorName: "Meridian Computer Sdn Bhd", optionNumber: 2, optionLabel: "Option A", model: "HP E27 G5", specification: "27-inch IPS, 1920 × 1080, height-adjustable stand", unitPrice: 790, vsPlaceholderPercent: -12, leadTimeDays: 14, warrantyYears: 3, validUntil: "2026-12-24", stock: 20, quotationRef: "MCS-2026-1187", attachmentName: "Meridian-SR1037.xlsx", score: 79, scorePrice: 100, scoreLeadTime: 64, scoreSpecFit: 70, scoreWarranty: 100, scoreVendorPriority: 85, scoreTerms: 40, flags: "Quote expires before needed-by, Received after reminder" },
      { ...base, optionId: "OPT-1037-3", vendorId: "V-100311", vendorName: "Meridian Computer Sdn Bhd", optionNumber: 3, optionLabel: "Option B", model: "HP E27q G5", specification: "27-inch IPS, 2560 × 1440, height-adjustable stand", unitPrice: 960, vsPlaceholderPercent: 7, leadTimeDays: 10, warrantyYears: 3, validUntil: "2026-12-24", stock: 8, quotationRef: "MCS-2026-1187", attachmentName: "Meridian-SR1037.xlsx", score: 76, scorePrice: 82, scoreLeadTime: 80, scoreSpecFit: 95, scoreWarranty: 100, scoreVendorPriority: 85, scoreTerms: 40, flags: "Over placeholder, Quote expires before needed-by, Received after reminder" },
      { ...base, optionId: "OPT-1037-4", vendorId: "V-100234", vendorName: "Northwind Tech Supplies", optionNumber: 4, optionLabel: "", model: "Dell P2725H", specification: "27-inch IPS, 2560 × 1440, USB-C 90 W, height-adjustable stand", unitPrice: 845, vsPlaceholderPercent: -6, leadTimeDays: 5, warrantyYears: 3, validUntil: "2026-12-30", stock: 12, quotationRef: "Q-NW-4471", attachmentName: "Q-NW-4471.pdf", score: 86, scorePrice: 92, scoreLeadTime: 90, scoreSpecFit: 80, scoreWarranty: 100, scoreVendorPriority: 100, scoreTerms: 60, flags: "" },
    );
    act(s.requestId, "2026-12-15 08:00", "AI agent", "AI_AGENT", "Quotations scored · 4 options");
    act(s.requestId, "2026-12-15 08:00", "Opus", "OPUS", "Sent to IT Procurement to choose the vendor");
  }

  /* ---------------- SR-1040 · PO first review (Asset) ---------------- */
  {
    const s = sr({
      requestId: "SR-1040", status: "PO_FIRST_REVIEW", hardwareType: "14-inch laptop", quantity: 2,
      requestedFor: "arjun.menon@company.example, nurul.huda@company.example", submittedAt: t("2026-12-07 09:00"),
      hodApprovedAt: t("2026-12-07 14:30"), neededBy: "2027-01-12",
      justification: "Two replacement laptops for engineers whose current machines are out of warranty and failing.",
      ...task("task-b77e", "PO_FIRST_REVIEW", "2026-12-15 08:35"),
    });
    srs.push(s);
    front(s, "2026-12-07 09:00", "2026-12-07 14:30");
    const vids = CATEGORY_ORDER.Laptops!.slice(0, 3);
    act(s.requestId, "2026-12-08 10:00", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-08 10:01", "Opus", "OPUS", "RFQ emailed to 3 vendors", vids.map((v) => vendor(v).vendorName).join(", "));
    const { rfqId, raw } = rfq(s, "2026-12-08 10:01", "2026-12-11 17:00", "2026-12-10 09:00", vids,
      { "V-100478": "2026-12-09 11:00", "V-100234": "2026-12-10 15:30", "V-100311": "2026-12-11 10:00" },
      { closedAt: "2026-12-11 17:00", closeReason: "DEADLINE", afterReminder: ["V-100234", "V-100311"], remindersSent: ["V-100234", "V-100311"] });
    act(s.requestId, "2026-12-10 09:00", "Opus Scheduler", "OPUS_SCHEDULER", "Reminder sent to 2 vendors", "Northwind Tech Supplies, Meridian Computer Sdn Bhd");
    act(s.requestId, "2026-12-11 17:00", "Opus", "OPUS", "RFQ closed · quote deadline passed");
    const o = scored(s, rfqId, raw, "2026-12-11 17:05");
    act(s.requestId, "2026-12-11 17:05", "AI agent", "AI_AGENT", `Quotations scored · ${o.length} options`);
    const pick = o.find((x) => x.vendorId === "V-100478") ?? cheapest(o);
    choices.push({ requestId: s.requestId, optionId: pick.optionId, chosenBy: "Priya Nair", chosenAt: t("2026-12-15 08:30") });
    act(s.requestId, "2026-12-15 08:30", "Priya Nair", "PERSON", `Vendor chosen · ${pick.vendorName}`, pick.optionLabel || pick.model);
    const po = draftPo("PO-DEMO-0040", s, pick, vendor(pick.vendorId), hw(s.hardwareType), COMPANIES[0], t("2026-12-15 08:34"));
    po.status = "FIRST_REVIEW";
    pos.push(po);
    act(s.requestId, "2026-12-15 08:34", "AI agent", "AI_AGENT", "PO drafted · PO-DEMO-0040");
    act(s.requestId, "2026-12-15 08:35", "Opus", "OPUS", "PO sent to IT Procurement for first review");
  }

  /* ---------------- SR-1042 · waiting for quotes (2 of 3) ---------------- */
  {
    const s = sr({
      requestId: "SR-1042", status: "WAITING_FOR_QUOTES", hardwareType: "27-inch monitor", quantity: 5,
      requestedFor: TEAM5.join(", "),
      description: "Monitors should have a height-adjustable stand and a USB-C input, to work with the team's existing laptop docks.",
      neededBy: "2026-12-30", submittedAt: t("2026-12-11 09:30"), hodApprovedAt: t("2026-12-14 10:00"),
      justification: "The infrastructure team is moving to dual-screen workstations for monitoring dashboards. Five engineers currently share two older 22-inch screens.",
    });
    srs.push(s);
    front(s, "2026-12-11 09:30", "2026-12-14 10:00", "Approved. Please go with height-adjustable models.");
    const vids = CATEGORY_ORDER.Monitors!.slice(0, 3);
    act(s.requestId, "2026-12-15 10:05", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-15 10:06", "Opus", "OPUS", "RFQ emailed to 3 vendors", vids.map((v) => vendor(v).vendorName).join(", "));
    rfq(s, "2026-12-15 10:06", "2026-12-18 17:00", "2026-12-17 09:00", vids, { "V-100234": "2026-12-15 10:48", "V-100311": "2026-12-15 11:02" });
    act(s.requestId, "2026-12-15 10:48", "Opus", "OPUS", "Quote received from Northwind Tech Supplies", "", true);
    act(s.requestId, "2026-12-15 11:02", "Opus", "OPUS", "Quote received from Meridian Computer Sdn Bhd", "", true);
  }

  /* ---------------- SR-1043 · PO drafting (Wei Tan) ---------------- */
  {
    const s = sr({
      requestId: "SR-1043", status: "PO_DRAFTING", hardwareType: "Wireless mouse", quantity: 4,
      requestedFor: "wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example, hafiz.ismail@company.example",
      submittedAt: t("2026-12-09 11:00"), hodApprovedAt: t("2026-12-09 16:00"), neededBy: "2027-01-08",
      justification: "Wireless mice for the four engineers moving to the hot-desking area.",
    }, "wei.tan@company.example");
    srs.push(s);
    front(s, "2026-12-09 11:00", "2026-12-09 16:00");
    const vids = CATEGORY_ORDER.Peripherals!.slice(0, 3);
    act(s.requestId, "2026-12-10 09:30", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-10 09:31", "Opus", "OPUS", "RFQ emailed to 3 vendors", vids.map((v) => vendor(v).vendorName).join(", "));
    const { rfqId, raw } = rfq(s, "2026-12-10 09:31", "2026-12-13 17:00", "2026-12-12 09:00", vids,
      { "V-100311": "2026-12-10 15:00", "V-100234": "2026-12-11 10:30", "V-100478": "2026-12-11 16:10" },
      { closedAt: "2026-12-11 16:10", closeReason: "ALL_REPLIED" });
    act(s.requestId, "2026-12-11 16:10", "Opus", "OPUS", "RFQ closed · all vendors replied");
    const o = scored(s, rfqId, raw, "2026-12-11 16:15");
    act(s.requestId, "2026-12-11 16:15", "AI agent", "AI_AGENT", `Quotations scored · ${o.length} options`);
    const pick = cheapest(o);
    choices.push({ requestId: s.requestId, optionId: pick.optionId, chosenBy: "Priya Nair", chosenAt: t("2026-12-15 10:20") });
    act(s.requestId, "2026-12-15 10:20", "Priya Nair", "PERSON", `Vendor chosen · ${pick.vendorName}`, pick.optionLabel || pick.model);
  }

  /* ---------------- SR-1044 · with HOD, round 1, AI no issues ---------------- */
  {
    const s = sr({
      requestId: "SR-1044", status: "WITH_HOD", hardwareType: "16-inch laptop", quantity: 1,
      requestedFor: "hafiz.ismail@company.example", submittedAt: t("2026-12-15 09:00"), neededBy: "2027-01-20",
      description: "32 GB RAM needed for running local Kubernetes clusters.",
      justification: "Hafiz is taking over the platform engineering role and needs a workstation-class laptop to run local test clusters.",
      ...task("sim-exec-1044", "HOD_SR_REVIEW", "2026-12-15 09:05"),
      aiReviewedAt: t("2026-12-15 09:05"), aiReviewStatus: true, aiDecision: "PASSED",
      aiComment: "No anomalies found. The request is complete and consistent with procurement requirements.",
    });
    srs.push(s);
    front(s, "2026-12-15 09:00");
  }

  /* ---------------- SR-1045 · AI scoring ---------------- */
  {
    const s = sr({
      requestId: "SR-1045", status: "SCORING", hardwareType: "USB-C docking station", quantity: 3,
      requestedFor: "wei.tan@company.example, arjun.menon@company.example, aisyah.rahman@company.example",
      submittedAt: t("2026-12-08 15:00"), hodApprovedAt: t("2026-12-09 10:00"), neededBy: "2027-01-15",
      justification: "Docks for the three hot desks in the new collaboration area.",
    });
    srs.push(s);
    front(s, "2026-12-08 15:00", "2026-12-09 10:00");
    const vids = CATEGORY_ORDER.Peripherals!.slice(0, 3);
    act(s.requestId, "2026-12-11 10:00", "Priya Nair", "PERSON", "Vendors selected", "3 registered vendors");
    act(s.requestId, "2026-12-11 10:01", "Opus", "OPUS", "RFQ emailed to 3 vendors", vids.map((v) => vendor(v).vendorName).join(", "));
    rfq(s, "2026-12-11 10:01", "2026-12-14 17:00", "2026-12-13 09:00", vids,
      { "V-100311": "2026-12-12 09:40", "V-100234": "2026-12-13 14:00" },
      { closedAt: "2026-12-14 17:00", closeReason: "DEADLINE", afterReminder: ["V-100234"], remindersSent: ["V-100234", "V-100478"] });
    act(s.requestId, "2026-12-13 09:00", "Opus Scheduler", "OPUS_SCHEDULER", "Reminder sent to 2 vendors", "Northwind Tech Supplies, Kinta IT Solutions");
    act(s.requestId, "2026-12-14 17:00", "Opus", "OPUS", "RFQ closed · quote deadline passed", "2 of 3 vendors replied");
  }

  /* ---------------- SR-1046 · with HOD, round 1, 2 AI notes (spec) ---------------- */
  {
    const agents = ["farid.hassan", "lina.wong", "kumar.raj", "siti.aminah", "jason.lee", "nadia.omar", "ravi.shankar", "amir.yusof"].map((x) => `${x}@company.example`);
    const s = sr({
      requestId: "SR-1046", status: "WITH_HOD", hardwareType: "Wireless headset", quantity: 8,
      requestedFor: agents.join(", "), submittedAt: t("2026-12-15 08:05"), neededBy: "2027-01-10",
      deliveryAddress: "Head office, Level 3, IT Service Desk",
      justification: "Our 8 service desk agents need wireless headsets so they can stay on calls while walking to users' desks.",
      aiReviewedAt: t("2026-12-15 08:10"), aiFieldsChecked: 11, aiFieldsComplete: true, aiIssueCount: 2,
      aiChecksPassed: "Cost centre IT-1300 matches the IT Service Desk.\nDaniel Lim is the requester's HOD.",
      aiNotes: "Price: the RM 300 placeholder is about 25% above the current average for this item (about RM 240).\nQuantity: 2 of the 8 agents received headsets in September (SR-0987).",
      aiSuggestion: "Approve for 6 headsets, or return the request and ask why all 8 agents need new ones.",
      ...task("sim-exec-1046", "HOD_SR_REVIEW", "2026-12-15 08:10"),
      aiReviewStatus: true, aiDecision: "RETURN",
      aiComment: "1) You asked for 8 × Wireless headset, but 2 of the 8 agents received headsets in September (SR-0987); please request 6, or explain why all 8 need new ones. 2) The RM 300 unit price is about 25% above the recent average for this item (about RM 240); please check the estimate.",
    }, "farid.hassan@company.example");
    srs.push(s);
    front(s, "2026-12-15 08:05");
  }

  /* ---------------- SR-1047 · select vendors (spec) ---------------- */
  {
    const s = sr({
      requestId: "SR-1047", status: "SELECT_VENDORS", hardwareType: "14-inch laptop", quantity: 1,
      requestedFor: "nurul.huda@company.example", submittedAt: t("2026-12-14 11:00"), hodApprovedAt: t("2026-12-15 09:40"),
      neededBy: "2027-01-05",
      justification: "Laptop for Nurul Huda, who joins the infrastructure team on 5 Jan.",
      ...task("task-9d10", "VENDOR_SELECTION", "2026-12-15 09:40"),
    });
    srs.push(s);
    front(s, "2026-12-14 11:00", "2026-12-15 09:40", "Approved for the new joiner.");
    act(s.requestId, "2026-12-15 09:40", "AI agent", "AI_AGENT", "RFQ email drafted", "", true);
  }

  /* ---------------- SR-1048 · with HOD, round 2 (Wei Tan) ---------------- */
  {
    const prev = { quantity: 4, estimatedTotal: 2600, justification: "Monitors for the new war room." };
    const s = sr({
      requestId: "SR-1048", status: "WITH_HOD", hardwareType: "24-inch monitor", quantity: 3, revisionRound: 1,
      requestedFor: "wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example",
      submittedAt: t("2026-12-10 14:00"), neededBy: "2027-01-12",
      justification: "Three monitors for the incident war room's wall-mounted rotation desk: one per on-call seat. The fourth seat reuses an existing screen.",
      lastReturnBy: "Daniel Lim", lastReturnAt: t("2026-12-11 10:30"),
      lastReturnComment: "Which desks are these for? The war room only has three seats.",
      resubmittedAt: t("2026-12-14 15:30"), previousVersion: prev, changedFields: "quantity, estimatedTotal, justification",
      aiReviewedAt: t("2026-12-10 14:05"), aiFieldsChecked: 11, aiFieldsComplete: true, aiIssueCount: 1,
      aiChecksPassed: "Cost centre IT-1100 matches Information Technology.\nDaniel Lim is the requester's HOD.",
      aiNotes: "Quantity: 4 items requested for 3 people.",
      aiSuggestion: "Check the notes above before approving, or return the request and ask the requester to clarify.",
      ...task("task-f204", "HOD_SR_REVIEW", "2026-12-14 15:30"),
    }, "wei.tan@company.example");
    srs.push(s);
    front(s, "2026-12-10 14:00");
    act(s.requestId, "2026-12-11 10:30", "Daniel Lim", "PERSON", "Returned by Daniel Lim", s.lastReturnComment);
    act(s.requestId, "2026-12-14 15:30", "Wei Tan", "PERSON", "Request resubmitted", "Round 2 of 2 · changed: quantity, estimated total, justification");
    act(s.requestId, "2026-12-14 15:30", "Opus", "OPUS", "Sent to Daniel Lim for review", "Round 2 of 2 · final");
  }

  /* ---------------- SR-1049 · AI review in progress ---------------- */
  {
    const s = sr({
      requestId: "SR-1049", status: "AI_REVIEW", hardwareType: "Webcam (1080p)", quantity: 2,
      requestedFor: "aisyah.rahman@company.example, wei.tan@company.example", submittedAt: t("2026-12-15 10:30"),
      neededBy: "2027-01-08", justification: "External webcams for the two meeting-room PCs used for vendor calls.",
    });
    srs.push(s);
    act(s.requestId, "2026-12-15 10:30", "Aisyah Rahman", "PERSON", "Request submitted");
  }

  /* ---------------- SR-1050 · draft ---------------- */
  srs.push(sr({
    requestId: "SR-1050", status: "DRAFT", hardwareType: "Wireless keyboard", quantity: 3,
    requestedFor: "aisyah.rahman@company.example", createdAt: t("2026-12-14 17:20"), neededBy: "2027-01-20",
    justification: "",
  }));

  /* ---------------- SR-1051 · HOD approved, Opus drafting the RFQ email (spec 05) ---------------- */
  {
    const s = sr({
      requestId: "SR-1051", status: "RFQ_DRAFTING", hardwareType: "27-inch monitor", quantity: 5,
      requestedFor: "aisyah.rahman@company.example, wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example, hafiz.ismail@company.example",
      description: "Monitors should have a height-adjustable stand and a USB-C input, to work with the team's existing laptop docks.",
      submittedAt: t("2026-12-15 15:40"), hodApprovedAt: t("2026-12-16 10:15"), neededBy: "2026-12-30",
      justification: "The infrastructure team is moving to dual-screen workstations for monitoring dashboards. Five engineers currently share two older 22-inch screens.",
      updatedAt: t("2026-12-16 10:15"),
    });
    srs.push(s);
    front(s, "2026-12-15 15:40");
    act(s.requestId, "2026-12-16 10:15", "Daniel Lim", "PERSON", "Approved by Daniel Lim", "");
  }

  const opusTasks = srs.filter((s) => (s.status === "WITH_HOD" || s.status === "RETURNED") && s.revisionRound === 0 || s.status === "WITH_HOD" && s.revisionRound === 1 || s.status === "SELECT_VENDORS" || s.status === "SCORES_READY" || s.status === "PO_FIRST_REVIEW" || s.status === "PO_WITH_HOD" || s.status === "PO_SECOND_REVIEW").map((s) => seedTask(s, rfqs, options, pos));
  return { srs, activities, rfqs, rfqVendors, options, choices, pos, opusTasks, seq: { sr: 1051, po: 41, rfq: 0 } };
}

function addMin(hhmm: string, mins: number) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h! * 60 + m! + mins;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
