export type Role = "requester" | "hod" | "itp";

export type SrStatus =
  | "DRAFT"
  | "AI_REVIEW"
  | "WITH_HOD"
  | "RETURNED"
  | "RFQ_DRAFTING"
  | "SELECT_VENDORS"
  | "WAITING_FOR_QUOTES"
  | "SCORING"
  | "SCORES_READY"
  | "PO_DRAFTING"
  | "PO_FIRST_REVIEW"
  | "PO_WITH_HOD"
  | "PO_SECOND_REVIEW"
  | "COMPLETED"
  | "CANCELLED";

export type TaskType =
  | "HOD_SR_REVIEW"
  | "REQUESTER_REVISION"
  | "VENDOR_SELECTION"
  | "VENDOR_CHOICE"
  | "PO_FIRST_REVIEW"
  | "PO_HOD_REVISION"
  | "PO_SECOND_REVIEW";

export type AiDecision = "PASSED" | "RETURN" | "";

/**
 * An open Opus off-platform task (key opustask:{requestId}, spec 02 section 3.5).
 * Holds the callback token: never send this record to the browser or the outbound log.
 */
export interface OpusTask {
  requestId: string;
  executionId: string;
  taskType: TaskType;
  revisionRound: number;
  callbackUrl: string;
  callbackToken: string;
  callbackTokenHeader: string;
  /** The SR JSON exactly as Opus sent it */
  srInput: string;
  receivedAt: string;
}

export type ActorType = "PERSON" | "OPUS" | "OPUS_SCHEDULER" | "AI_AGENT";

export interface ServiceRequest {
  requestId: string;
  status: SrStatus;
  revisionRound: number;
  requesterName: string;
  requesterEmail: string;
  country: string;
  businessUnit: string;
  companyName: string;
  departmentName: string;
  costCentre: string;
  requestType: string;
  hardwareType: string;
  placeholderUnitPrice: number;
  currency: string;
  quantity: number;
  estimatedTotal: number;
  requestedFor: string;
  description: string;
  deliveryAddress: string;
  neededBy: string; // YYYY-MM-DD
  hodName: string;
  hodEmail: string;
  justification: string;
  createdAt: string;
  submittedAt: string; // "" for drafts
  updatedAt: string;
  aiFieldsChecked: number;
  aiIssueCount: number;
  aiFieldsComplete: boolean;
  aiChecksPassed: string;
  aiNotes: string;
  aiSuggestion: string;
  aiReviewedAt: string;
  /** AI result carried by the HOD round-1 off-platform task (spec 02) */
  aiReviewStatus?: boolean;
  aiDecision?: AiDecision;
  aiComment?: string;
  opusCaseId: string;
  openTaskId: string;
  openTaskType: TaskType | "";
  taskCreatedAt: string;
  /** Round-1 snapshot of editable fields, kept when the requester resubmits */
  previousVersion?: Partial<ServiceRequest> | null;
  changedFields?: string;
  /** HOD decision fields */
  hodApprovedAt?: string;
  lastReturnComment?: string;
  lastReturnBy?: string;
  lastReturnAt?: string;
  resubmittedAt?: string;
}

export interface Activity {
  requestId: string;
  at: string;
  actorName: string;
  actorType: ActorType;
  action: string;
  comment: string;
  /** If true, only IT Procurement may see this entry */
  internal?: boolean;
}

export interface HardwareCatalogue {
  hardwareType: string;
  category: string;
  placeholderUnitPrice: number;
  materialCode: string;
}

export interface Vendor {
  vendorId: string;
  vendorName: string;
  vendorEmail: string;
  registered: boolean;
}

export interface VendorCategory {
  category: string;
  vendorId: string;
  priority: number;
}

export interface Person {
  email: string;
  name: string;
  role: Role | "STAFF";
  department: string;
  hodEmail: string;
  country: string;
  businessUnit: string;
  companyName: string;
  costCentre: string;
}

export interface CompanyReference {
  companyName: string;
  businessUnit: string;
  companyCode: string;
  defaultPlant: string;
}

export type CloseReason = "DEADLINE" | "ALL_REPLIED" | "MANUAL";

export interface Rfq {
  rfqId: string;
  requestId: string;
  quoteDeadline: string;
  reminderAt: string;
  sentAt: string;
  closedAt: string;
  closeReason: CloseReason | "";
  emailSubject: string;
  emailBody: string;
  selectedBy: string;
  scoredAt: string;
}

export interface RfqVendor {
  rfqId: string;
  vendorId: string;
  vendorName: string;
  vendorEmail: string;
  status: "WAITING" | "RECEIVED";
  receivedAt: string;
  attachmentName: string;
  attachmentUrl: string;
  optionCount: number;
  remindersSent: number;
  afterReminder: boolean;
}

export interface QuoteOption {
  optionId: string;
  rfqId: string;
  vendorId: string;
  vendorName: string;
  optionNumber: number;
  optionLabel: string;
  model: string;
  specification: string;
  unitPrice: number;
  currency: string;
  vsPlaceholderPercent: number;
  leadTimeDays: number;
  warrantyYears: number;
  validUntil: string;
  stock: number;
  quotationRef: string;
  attachmentName: string;
  score: number;
  scorePrice: number;
  scoreLeadTime: number;
  scoreSpecFit: number;
  scoreWarranty: number;
  scoreVendorPriority: number;
  scoreTerms: number;
  flags: string; // comma-separated
}

export interface VendorChoice {
  requestId: string;
  optionId: string;
  reason: string;
  reasonOther: string;
  chosenBy: string;
  chosenAt: string;
}

export type PoStatus =
  | "DRAFTED"
  | "FIRST_REVIEW"
  | "WITH_HOD"
  | "SECOND_REVIEW"
  | "APPROVED"
  | "CANCELLED";

export interface PurchaseOrder {
  poId: string;
  requestId: string;
  status: PoStatus;
  poType: string;
  companyCode: string;
  purchasingGroup: string;
  vendorId: string;
  vendorName: string;
  vendorEmail: string;
  plant: string;
  accountAssignment: "COST_CENTRE" | "ASSET";
  costCentre: string;
  materialCode: string;
  quantity: number;
  unitPrice: number;
  itemDetails: string;
  deliveryAddress: string;
  neededBy: string;
  justification: string;
  subtotal: number;
  sst: number;
  total: number;
  quotationRef: string;
  quotationValidUntil: string;
  attachmentName: string;
  aiChecks: string;
  draftedAt: string;
  approvedBy: string;
  approvedAt: string;
  pdfPath: string;
  /** IT Procurement comment when sending to HOD */
  itpComment: string;
  itpCommentBy: string;
  itpCommentAt: string;
  /** HOD revision */
  hodComment: string;
  hodRevisedAt: string;
  hodChangedFields: string;
  beforeHod?: { deliveryAddress: string; neededBy: string; justification: string } | null;
  cancelComment: string;
  editedFields: string;
}

/** Flat JSON event from Opus */
export type OpusEvent = Record<string, string | number | boolean> & {
  eventId: string;
  eventType: string;
  requestId: string;
};

export interface OutboundCall {
  call: string;
  name: string;
  at: string;
  simulated: boolean;
  /** Method and path called, e.g. "POST /case" (Case API calls only) */
  path?: string;
  payload: Record<string, unknown>;
  result: string;
}
