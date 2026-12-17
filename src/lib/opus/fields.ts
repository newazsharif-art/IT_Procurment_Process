/**
 * The SR fields sent to Opus with call A (specs/01-spec-newSR.md section 4). Also the shape
 * Opus echoes back in the HOD off-platform task (specs/02-spec-approveServiceRequestR1.md 3.3).
 * No "server-only": the seed script uses it too.
 */
import type { ServiceRequest } from "../types";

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
