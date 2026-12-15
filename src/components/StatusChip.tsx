"use client";
import type { Role, SrStatus } from "@/lib/types";
import { statusLabel, statusTone } from "@/lib/rules";
import { ToneChip } from "./ui";

export default function StatusChip({ status, role, size }: { status: SrStatus; role: Role; size?: "small" | "medium" }) {
  return <ToneChip label={statusLabel(status, role)} tone={statusTone(status)} size={size} />;
}
