/**
 * The SR fields sent to Opus with call A (specs/01-spec-newSR.md section 4). Also the shape
 * Opus echoes back in the HOD off-platform task (specs/02-spec-approveServiceRequestR1.md 3.3).
 * No "server-only": the seed script uses it too.
 */
import type { PurchaseOrder, ServiceRequest } from "../types";

export function srCaseFields(sr: ServiceRequest, submittedAt = sr.submittedAt): Record<string, string | number> {
  return {
    requestId: sr.requestId, opusCaseId: sr.opusCaseId, submittedAt, status: "SUBMITTED", revisionRound: 0,
    requesterName: sr.requesterName, requesterEmail: sr.requesterEmail, country: sr.country,
    businessUnit: sr.businessUnit, companyName: sr.companyName, departmentName: sr.departmentName,
    costCentre: sr.costCentre, requestType: sr.requestType, hardwareType: sr.hardwareType,
    placeholderUnitPrice: sr.placeholderUnitPrice, currency: "MYR", quantity: sr.quantity,
    estimatedTotal: sr.estimatedTotal, requestedFor: sr.requestedFor, description: sr.description,
    deliveryAddress: sr.deliveryAddress, neededBy: sr.neededBy, hodName: sr.hodName, hodEmail: sr.hodEmail,
    justification: sr.justification,
  };
}

/**
 * The SR JSON as the approving HOD round's "Response JSON" would carry it (specs 02 to 04): call A
 * fields, the round-1 AI result, and the HOD keys of each round. The input of the Email RFQ Generator,
 * which appends emailDraft before the vendor-selection task (specs/05-spec-selectVendorsForRfq.md).
 */
export function approvedSrJson(sr: ServiceRequest): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...srCaseFields(sr), aiReviewStatus: sr.aiReviewStatus, aiDecision: sr.aiDecision, aiComment: sr.aiComment,
  };
  if (sr.revisionRound >= 1) {
    Object.assign(out, {
      hodReviewStatus: false, commentToRequestorR1: sr.lastReturnComment ?? "", status: "RESUBMITTED", revisionRound: 1,
      changedFields: sr.changedFields ?? "", resubmittedAt: sr.resubmittedAt ?? "", hodReviewStatusR2: true, commentToRequestorR2: "",
    });
  } else {
    Object.assign(out, { hodReviewStatus: true, commentToRequestorR1: "" });
  }
  return out;
}

/**
 * The first review's "Response JSON" for a PO sent to the HOD (specs/07-spec-approvePurchaseOrder.md
 * section 6), rebuilt from the stored PO: the input of the PO revision task
 * (specs/08-spec-revisePurchaseOrder.md section 3). Used by the seed and when the simulator has no
 * Response JSON. The first review's edits are not known any more, so review.editedFields is [].
 */
export function poSentToHodJson(po: PurchaseOrder, reviewerEmail: string): Record<string, unknown> {
  return {
    requestId: po.requestId,
    review: {
      round: "FIRST", decision: "SEND_TO_HOD", comment: po.itpComment,
      reviewedBy: { name: po.itpCommentBy, email: reviewerEmail, role: "IT Procurement" },
      reviewedAt: po.itpCommentAt, editedFields: [],
    },
    // As the first review returns it: beforeHod stays null (spec 07 6.2).
    purchaseOrder: { ...po, status: "WITH_HOD", beforeHod: null },
  };
}

/**
 * The HOD revision's "Response JSON" (specs/08-spec-revisePurchaseOrder.md section 6), rebuilt from the
 * stored PO: the input of the PO second-review task (specs/09-spec-approvePurchaseOrderR2.md section 3).
 * Used by the seed and when the simulator has no Response JSON. The revision's editedFields come from
 * hodChangedFields, with before from beforeHod and after from the PO.
 */
export function poRevisedJson(po: PurchaseOrder, reviewerEmail: string, hod: { name: string; email: string }): Record<string, unknown> {
  const sent = poSentToHodJson(po, reviewerEmail);
  const changed = po.hodChangedFields.split(",").map((f) => f.trim()).filter(Boolean) as ("deliveryAddress" | "neededBy" | "justification")[];
  return {
    requestId: sent.requestId,
    review: sent.review,
    revision: {
      round: "HOD_REVISION", decision: "SUBMIT_REVISION", comment: po.hodComment,
      revisedBy: { name: hod.name, email: hod.email, role: "HOD" },
      revisedAt: po.hodRevisedAt,
      editedFields: changed.map((field) => ({ field, before: po.beforeHod?.[field] ?? "", after: po[field] })),
    },
    purchaseOrder: { ...po, status: "SECOND_REVIEW" },
  };
}
