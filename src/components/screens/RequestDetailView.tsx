"use client";
import { Alert, Box, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
import { ActivityTimeline, InfoNote, LinkButton, PageHeader, RefreshButton, SectionCard, SimulationBar, type ActivityData } from "../ui";
import StatusChip from "../StatusChip";
import RequestDetails from "./RequestDetails";
import type { ServiceRequest, SrStatus } from "@/lib/types";
import { fmtDateTime } from "@/lib/format";

const STEPS = ["Submitted", "HOD approved", "Quotes from vendors", "Vendor chosen", "PO approved"];

function stepFor(s: ServiceRequest): { active: number; errorAt?: number } {
  const map: Partial<Record<SrStatus, number>> = {
    DRAFT: 0, AI_REVIEW: 1, WITH_HOD: 1, RETURNED: 1, RFQ_DRAFTING: 2, SELECT_VENDORS: 2, WAITING_FOR_QUOTES: 2, SCORING: 2,
    SCORES_READY: 3, PO_DRAFTING: 4, PO_FIRST_REVIEW: 4, PO_WITH_HOD: 4, PO_SECOND_REVIEW: 4, COMPLETED: 5,
  };
  if (s.status === "CANCELLED") return s.hodApprovedAt ? { active: 4, errorAt: 4 } : { active: 1, errorAt: 1 };
  return { active: map[s.status] ?? 0 };
}

export default function RequestDetailView({ sr, activity, poId, simulated, justSubmitted }: { sr: ServiceRequest; activity: ActivityData[]; poId: string | null; simulated: boolean; justSubmitted: boolean }) {
  const { active, errorAt } = stepFor(sr);
  return (
    <>
      <PageHeader
        back={{ href: "/requester/requests", label: "My requests" }}
        title={`${sr.requestId} · ${sr.hardwareType} × ${sr.quantity}`}
        chips={<StatusChip status={sr.status} role="requester" size="medium" round={sr.revisionRound} />}
        subtitle={sr.submittedAt ? `Submitted ${fmtDateTime(sr.submittedAt)}` : "Not submitted yet"}
        actions={
          <>
            <RefreshButton />
            {sr.status === "RETURNED" && <LinkButton href={`/requester/requests/${sr.requestId}/revise`} icon="edit">Revise</LinkButton>}
            {sr.status === "COMPLETED" && poId && <LinkButton href={`/itp/po/${poId}/pdf`} icon="picture_as_pdf">View PO PDF</LinkButton>}
          </>
        }
      />
      {justSubmitted && (
        <Alert severity="success" sx={{ mb: 2 }} role="status">
          {sr.requestId} submitted. {sr.status === "WITH_HOD" ? `The AI agent has checked it and it is now with ${sr.hodName}.` : "The AI agent is checking it."}
        </Alert>
      )}
      {simulated && sr.status === "AI_REVIEW" && (
        <SimulationBar srId={sr.requestId} actions={[{ action: "advance", label: "Run AI review", icon: "auto_awesome" }]} />
      )}
      {sr.status === "RETURNED" && sr.lastReturnComment && (
        <Box sx={{ mb: 3 }}>
          <InfoNote tone="warning" icon="undo">
            <strong>Returned by {sr.lastReturnBy ?? sr.hodName}, {fmtDateTime(sr.lastReturnAt)}:</strong> “{sr.lastReturnComment}” Revise and resubmit it. This is the last round.
          </InfoNote>
        </Box>
      )}
      <SectionCard dense>
        <Stepper activeStep={active} alternativeLabel aria-label="Progress">
          {STEPS.map((label, i) => (
            <Step key={label} completed={i < active && errorAt !== i}>
              <StepLabel error={errorAt === i} optional={errorAt === i ? <Typography variant="caption" color="error" sx={{ display: "block", textAlign: "center" }}>Cancelled</Typography> : undefined}>
                {label}
              </StepLabel>
            </Step>
          ))}
        </Stepper>
      </SectionCard>
      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 3, mt: 3 }}>
        <SectionCard title="Request details" icon="description" id="details-h">
          <RequestDetails sr={sr} />
        </SectionCard>
        <Stack gap={3}>
          <SectionCard title="Activity" icon="history" id="activity-h">
            <ActivityTimeline items={activity} />
          </SectionCard>
          {sr.status !== "COMPLETED" && sr.status !== "CANCELLED" && sr.status !== "DRAFT" && (
            <InfoNote>Vendor quotations and scores are handled by IT Procurement. You'll see the PO here once it's approved.</InfoNote>
          )}
        </Stack>
      </Box>
    </>
  );
}
