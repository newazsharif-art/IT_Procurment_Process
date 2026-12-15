import type { WriteOp } from "./store/kv";
import type { ServiceRequest } from "./types";

/** Writes for one SR record plus its index entries (section 9.1). */
export function srIndexOps(sr: ServiceRequest): WriteOp[] {
  const score = new Date(sr.submittedAt || sr.createdAt).getTime() || Date.now();
  return [
    { op: "set", key: `sr:${sr.requestId}`, value: JSON.stringify(sr) },
    { op: "zadd", key: "sr:all", score, member: sr.requestId },
    { op: "sadd", key: `sr:by-requester:${sr.requesterEmail}`, member: sr.requestId },
    { op: "sadd", key: `sr:by-hod:${sr.hodEmail}`, member: sr.requestId },
  ];
}
