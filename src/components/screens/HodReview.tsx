"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, Stack,
  TextField, Typography,
} from "@mui/material";
import Icon from "../Icon";
import { ActivityTimeline, InfoNote, PageHeader, SectionCard, ToneChip, postJson, type ActivityData } from "../ui";
import StatusChip from "../StatusChip";
import RequestDetails from "./RequestDetails";
import type { ServiceRequest } from "@/lib/types";
import { fmtDate, fmtDateTime, money } from "@/lib/format";

function AiPanel({ sr }: { sr: ServiceRequest }) {
  const round2 = sr.revisionRound >= 1;
  const passed = sr.aiChecksPassed.split("\n").filter(Boolean);
  const notes = sr.aiNotes.split("\n").filter(Boolean);
  return (
    <SectionCard title="AI agent suggestion" icon="auto_awesome" tone="tertiary" id="ai-h">
      {round2 && (
        <Box sx={{ mb: 2 }}>
          <ToneChip label="Revision · not re-checked" tone="neutral" icon="history" />
          <Typography variant="body2" sx={{ mt: 1 }}>The requester's revision wasn't re-checked by the AI agent. This is the round-1 result.</Typography>
        </Box>
      )}
      {!sr.aiReviewedAt ? (
        <Typography variant="body2">The AI agent hasn't finished checking this request yet.</Typography>
      ) : sr.aiDecision !== undefined ? (
        <AiVerdict sr={sr} />
      ) : (
        <Stack gap={1.5}>
          <Stack direction="row" gap={1} alignItems="center">
            <Icon name="fact_check" />
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {sr.aiFieldsComplete ? `All ${sr.aiFieldsChecked} fields are complete.` : `${sr.aiFieldsChecked} fields checked.`}
            </Typography>
          </Stack>
          {passed.length > 0 && (
            <Box>
              <Typography variant="caption" sx={{ opacity: 0.85 }}>Checks passed</Typography>
              <Stack component="ul" gap={0.5} sx={{ m: 0, mt: 0.5, p: 0, listStyle: "none" }}>
                {passed.map((p) => <Stack component="li" key={p} direction="row" gap={1}><Icon name="check_circle" size={18} /><Typography variant="body2">{p}</Typography></Stack>)}
              </Stack>
            </Box>
          )}
          <Box>
            <Typography variant="caption" sx={{ opacity: 0.85 }}>{notes.length ? `${notes.length} note${notes.length > 1 ? "s" : ""}` : "Notes"}</Typography>
            {notes.length === 0 ? <Typography variant="body2">No issues found.</Typography> : (
              <Stack component="ul" gap={0.5} sx={{ m: 0, mt: 0.5, p: 0, listStyle: "none" }}>
                {notes.map((n) => <Stack component="li" key={n} direction="row" gap={1}><Icon name="flag" size={18} /><Typography variant="body2">{n}</Typography></Stack>)}
              </Stack>
            )}
          </Box>
          {sr.aiSuggestion && (
            <Box sx={{ borderLeft: "3px solid currentColor", pl: 1.5 }}>
              <Typography variant="caption" sx={{ opacity: 0.85 }}>Suggestion</Typography>
              <Typography variant="body2">{sr.aiSuggestion}</Typography>
            </Box>
          )}
        </Stack>
      )}
      <Divider sx={{ my: 2, borderColor: "currentColor", opacity: 0.2 }} />
      <Typography variant="caption">This is a suggestion. You make the decision.</Typography>
    </SectionCard>
  );
}

/** Spec 02: the AI review result sent with the Opus HOD round-1 task. */
function AiVerdict({ sr }: { sr: ServiceRequest }) {
  const chip =
    sr.aiReviewStatus === false ? { label: "AI review did not complete", tone: "neutral" as const, icon: "error" }
    : sr.aiDecision === "PASSED" ? { label: "AI: Passed", tone: "success" as const, icon: "check_circle" }
    : sr.aiDecision === "RETURN" ? { label: "AI suggests: Return", tone: "tertiary" as const, icon: "undo" }
    : { label: "No suggestion", tone: "neutral" as const, icon: "help" };
  return (
    <Stack gap={1.5}>
      <Box><ToneChip label={chip.label} tone={chip.tone} icon={chip.icon} /></Box>
      {sr.aiReviewStatus === false && <Typography variant="body2">The AI agent couldn't complete its review. Check the request yourself.</Typography>}
      {sr.aiComment && (
        <Box sx={{ borderLeft: "3px solid currentColor", pl: 1.5 }}>
          <Typography variant="caption" sx={{ opacity: 0.85 }}>AI agent's comment</Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>{sr.aiComment.replace(/ (?=\d+\) )/g, "\n")}</Typography>
        </Box>
      )}
    </Stack>
  );
}

function ChangesPanel({ sr }: { sr: ServiceRequest }) {
  const prev = sr.previousVersion;
  if (!prev || !sr.changedFields) return null;
  const fields = sr.changedFields.split(",").map((s) => s.trim()).filter(Boolean);
  const label: Record<string, string> = { hardwareType: "Hardware type", quantity: "Quantity", estimatedTotal: "Estimated cost", requestedFor: "Requested for", description: "Description", deliveryAddress: "Delivery address", neededBy: "Needed by", justification: "Justification" };
  const show = (k: string, v: unknown) => (k === "estimatedTotal" ? money(Number(v)) : k === "neededBy" ? fmtDate(String(v)) : String(v ?? ""));
  return (
    <SectionCard title="Changed since round 1" icon="difference" dense>
      <Stack gap={1}>
        {fields.map((k) => (
          <Box key={k}>
            <Typography variant="caption" color="text.secondary">{label[k] ?? k}</Typography>
            <Typography variant="body2">
              {["justification", "description", "requestedFor"].includes(k) ? "Rewritten" : <><s>{show(k, (prev as Record<string, unknown>)[k])}</s> → <strong>{show(k, (sr as unknown as Record<string, unknown>)[k])}</strong></>}
            </Typography>
          </Box>
        ))}
        {sr.lastReturnComment && <Typography variant="caption" color="text.secondary">Your round-1 comment: “{sr.lastReturnComment}”</Typography>}
      </Stack>
    </SectionCard>
  );
}

/** `taskOpen`: Opus's HOD task for this SR's round is open (both rounds need it to send the decision back, specs 02 and 04). */
export default function HodReview({ sr, activity, taskOpen }: { sr: ServiceRequest; activity: ActivityData[]; taskOpen: boolean }) {
  const router = useRouter();
  const round2 = sr.revisionRound >= 1;
  const canDecide = sr.status === "WITH_HOD" && taskOpen;
  const [comment, setComment] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"APPROVE" | "RETURN" | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function decide(decision: "APPROVE" | "RETURN") {
    if (decision === "RETURN" && !comment.trim()) {
      setFieldErr("A comment is required when you return a request");
      return;
    }
    if (decision === "RETURN" && round2 && !confirm) { setConfirm(true); return; }
    setConfirm(false);
    setBusy(decision); setErr(null);
    const { ok, data } = await postJson(`/api/requests/${sr.requestId}/decision`, { decision, comment });
    setBusy(null);
    if (!ok) { setErr(data.error ?? "Something went wrong"); setFieldErr(data.fields?.comment ?? null); return; }
    router.push("/hod/approvals");
    router.refresh();
  }

  return (
    <>
      <PageHeader
        back={{ href: "/hod/approvals", label: "Approvals" }}
        title={`${sr.requestId} · ${sr.hardwareType} × ${sr.quantity}`}
        chips={canDecide ? <ToneChip label={round2 ? "Round 2 of 2 · final" : "Round 1 of 2"} tone={round2 ? "warning" : "secondary"} size="medium" /> : <StatusChip status={sr.status} role="hod" size="medium" round={sr.revisionRound} />}
        subtitle={`From ${sr.requesterName}, ${sr.departmentName} · submitted ${fmtDateTime(sr.submittedAt)}`}
      />
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 3, alignItems: "start" }}>
        <Stack gap={3}>
          <SectionCard title="Request" icon="description" id="req-h"><RequestDetails sr={sr} /></SectionCard>
          {round2 && <ChangesPanel sr={sr} />}
          <SectionCard title="Activity" icon="history"><ActivityTimeline items={activity} /></SectionCard>
        </Stack>
        <Stack gap={3} sx={{ position: "sticky", top: 88 }}>
          <AiPanel sr={sr} />
          {canDecide ? (
            <SectionCard title="Your decision" icon="gavel" id="decision-h">
              {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
              <TextField
                label="Comment to requester"
                multiline minRows={3}
                value={comment}
                onChange={(e) => { setComment(e.target.value); setFieldErr(null); }}
                error={!!fieldErr}
                helperText={fieldErr ?? "Required when returning. Optional when approving."}
              />
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                {round2 ? "Returning it again cancels the request." : `Returning sends it to ${sr.requesterName} for one revision.`}
              </Typography>
              <Stack direction="row" justifyContent="flex-end" gap={1} sx={{ mt: 2 }}>
                <Button variant="text" color={round2 ? "error" : "primary"} onClick={() => decide("RETURN")} disabled={!!busy}
                  startIcon={busy === "RETURN" ? <CircularProgress size={16} /> : <Icon name={round2 ? "cancel" : "undo"} size={18} />}>
                  {round2 ? "Return and cancel" : "Return to requester"}
                </Button>
                <Button variant="contained" onClick={() => decide("APPROVE")} disabled={!!busy}
                  startIcon={busy === "APPROVE" ? <CircularProgress size={16} color="inherit" /> : <Icon name="check" size={18} />}>
                  Approve
                </Button>
              </Stack>
            </SectionCard>
          ) : (
            <InfoNote>
              {sr.status === "WITH_HOD"
                ? "Opus hasn't opened the approval task for this request yet. Refresh in a moment."
                : `This request isn't waiting for your decision. Status: ${sr.status.replaceAll("_", " ").toLowerCase()}.`}
            </InfoNote>
          )}
        </Stack>
      </Box>
      <Dialog open={confirm} onClose={() => setConfirm(false)} aria-labelledby="confirm-cancel-title">
        <DialogTitle id="confirm-cancel-title">Return and cancel {sr.requestId}?</DialogTitle>
        <DialogContent>
          <DialogContentText>This is the final round. Returning the request again cancels it, and {sr.requesterName} can't revise it.</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(false)}>Keep reviewing</Button>
          <Button color="error" variant="contained" onClick={() => decide("RETURN")}>Return and cancel</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
