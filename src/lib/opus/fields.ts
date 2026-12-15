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
