"use client";
import type { Role, SrStatus } from "@/lib/types";
import { statusLabel, statusTone } from "@/lib/rules";
import { ToneChip } from "./ui";

/** Pass `round` (the SR's revisionRound) so WITH_HOD shows its round-1 label. */
export default function StatusChip({ status, role, size, round }: { status: SrStatus; role: Role; size?: "small" | "medium"; round?: number }) {
  return <ToneChip label={statusLabel(status, role, round)} tone={statusTone(status)} size={size} />;
}
