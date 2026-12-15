"use client";
import { KeyValueGrid } from "../ui";
import type { ServiceRequest } from "@/lib/types";
import { fmtDate, money } from "@/lib/format";

export default function RequestDetails({ sr }: { sr: ServiceRequest }) {
  const items = [
    { label: "Company", value: `${sr.companyName} · ${sr.businessUnit} · ${sr.country}` },
    { label: "Department", value: sr.departmentName },
    { label: "Cost centre", value: sr.costCentre },
    { label: "Request type", value: sr.requestType },
    { label: "Hardware type", value: `${sr.hardwareType} · ${money(sr.placeholderUnitPrice)} placeholder price` },
    { label: "Quantity", value: `${sr.quantity} · estimate ${money(sr.estimatedTotal)}` },
    { label: "Requested by", value: `${sr.requesterName} · ${sr.requesterEmail}` },
    { label: "HOD", value: `${sr.hodName} · ${sr.hodEmail}` },
    { label: "Requested for", value: sr.requestedFor.split(",").map((s) => s.trim()).join("\n"), full: true },
    { label: "Delivery address", value: sr.deliveryAddress },
    { label: "Needed by", value: fmtDate(sr.neededBy) },
    ...(sr.description ? [{ label: "Description", value: sr.description, full: true }] : []),
    { label: "Justification", value: sr.justification, full: true },
  ];
  return <KeyValueGrid items={items} />;
}
