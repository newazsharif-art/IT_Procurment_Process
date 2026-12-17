# 03 · Requester revises a returned service request, round 1 (Opus off-platform task)

| | |
|---|---|
| Spec id | `03-spec-reviseServiceRequestR1` |
| Status | Implemented |
| Date | 2026-12-15 |
| Follows | `specs/02-spec-approveServiceRequestR1.md` (HOD returned the SR in round 1; SR is `RETURNED`) |
| Changes | Section 10.2 call **C** and the `TASK_CREATED (REQUESTER_REVISION)` event of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; screen R4 |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/workflow.ts` (`resubmit`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/app/(app)/requester/requests/[srId]/revise/page.tsx`, `src/components/screens/ReviseForm.tsx`, `src/lib/seed/data.ts` |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v320, read through the Opus MCP on 2026-12-15 23:55 MYT (section 9) |

## 1. Goal

When the HOD returns a request in round 1, the Opus workflow reaches the off-platform task
**"Procurement Request Input Revision"**. Opus calls the portal with the HOD's response. The portal then:

1. stores the task and its callback (same mechanism as spec 02);
2. keeps the SR in **Returned to requester · Round 1** and lets **only the SR's requester** revise it
   on screen R4;
3. on **Resubmit**, completes the Opus task by calling its callback. "Response JSON"
   (`workflow_output_vh2sl0zm6`) holds the **full revised SR**;
4. once Opus accepts, moves the SR to **With HOD**, round 2 (`WITH_HOD`, `revisionRound` 1).

This replaces call C (placeholder `POST {OPUS_BASE_URL}/tasks/{id}/complete`) and the
`TASK_CREATED (REQUESTER_REVISION)` event. The HOD round-2 approval that follows is covered by
`specs/04-spec-approveServiceRequestR2.md` (off-platform task `WITH_HOD_R2`).

## 2. Flow

```
HOD round 1 ── Return ──▶ SR: RETURNED (spec 02)
Opus workflow: Route Path Checker (false) ─▶ Off-platform task "Procurement Request Input Revision"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=RETURNED_R1   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state
        2. store task + callback; activity "Sent back to {requester} to revise"
        3. reply 200 within 15 s
                        │
Requester (R4) ── Resubmit ─▶ POST /api/requests/{srId}/resubmit                 (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_vh2sl0zm6 }, status: "success" }   (section 6)
                        │ 5. on Opus 200: SR → WITH_HOD, revisionRound 1
                        ▼
Opus workflow resumes ─▶ "Approve Procurement Request - Round 2" (out of scope)
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=RETURNED_R1
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value:

| `taskType` | Task | SR must be |
|---|---|---|
| `RETURNED_R1` | Requester revision after the round-1 return ("Procurement Request Input Revision") | `RETURNED`, `revisionRound` 0 |

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_6zpsbvuwa` | `json_string` | Input JSON | The HOD round-1 "Response JSON" (spec 02, 6.2): the SR JSON + AI fields + `hodReviewStatus` + `commentToRequestorR1` |
| Input | `workflow_input_vq23cnzhg` | `str` | Case ID | The Opus case id |
| Output | `workflow_output_vh2sl0zm6` | `json_string` | Response JSON | Filled by the portal on resubmit (section 6) |

The input keys and the output key are constants in `src/lib/opus/tasks.ts`, per `taskType`.

### 3.3 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_vh2sl0zm6` | 422 |
| SR JSON `hodReviewStatus` is `false` (the HOD returned it) | 409 `"{requestId} was not returned by the HOD"` |
| SR `status` is `RETURNED` and `revisionRound` is `0` | 409 `"{requestId} is not waiting for a revision"` |
| An open task already exists for the SR with another `execution_id` | 409 (the earlier task was not completed) |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02.

On success, in **one transaction**:

- SR: `openTaskId = execution_id`, `openTaskType = REQUESTER_REVISION`, `taskCreatedAt = now`,
  `updatedAt = now`. Status stays `RETURNED`.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `REQUESTER_REVISION`.
- Activity: `Sent back to {requesterName} to revise` (actor `Opus`), comment
  `Round 2 of 2 is the last round`.

## 4. Status and labels

No new codes or labels. While waiting: `RETURNED` → "Returned to requester · Round 1" (spec 02).
After resubmit: `WITH_HOD` with `revisionRound` 1 → "With HOD" (round 2).

## 5. Resubmit (screen R4)

### 5.1 Who can act

- Only the **requester** role, and only the SR's requester (unchanged: `apiUser("requester")` and the
  `requesterEmail` check).
- Only while `status = RETURNED`, `revisionRound = 0` and `opustask:{requestId}` exists with
  `taskType` `REQUESTER_REVISION`. Otherwise 409 `"{requestId} is not waiting for a revision"`.

### 5.2 R4 changes

- The revise page passes `taskOpen` (whether the task exists; never the task record) to `ReviseForm`.
- **Resubmit to HOD** is enabled only when `taskOpen`. Otherwise R4 shows
  "Opus hasn't opened the revision task yet. Refresh in a moment." and the button is disabled.
- Editable fields, validation and the HOD's comment banner are unchanged.

### 5.3 Processing

`POST /api/requests/{srId}/resubmit` (unchanged contract). `resubmit`:

1. validates as today (editable fields, hardware type, emails, dates);
2. builds the revised SR and `changedFields` as today;
3. **calls the Opus callback first** (section 6);
4. on Opus 200, in one transaction: SR `status = WITH_HOD`, `revisionRound = 1`, `previousVersion`,
   `changedFields`, `resubmittedAt`, `openTaskId = ""`, `openTaskType = ""`; activity
   `Request resubmitted`, comment `Round 2 of 2 · changed: …`; delete `opustask:{requestId}`.

Callback errors map to the same responses as spec 02, section 5.3 (409 when Opus no longer waits,
500 when the output is not declared, 502 otherwise). Nothing is written when the callback fails; the
requester keeps their edits on screen and can try again.

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_vh2sl0zm6": "{\"requestId\":\"SR-1031\", … ,\"quantity\":6, … ,\"status\":\"RESUBMITTED\",\"revisionRound\":1,\"changedFields\":\"quantity, estimatedTotal, justification\",\"resubmittedAt\":\"2026-12-16T09:15:00+08:00\"}"
  },
  "status": "success"
}
```

**"Response JSON" content: the full revised SR.** Start from the JSON received in the dispatch
(every key kept: AI fields, `hodReviewStatus`, `commentToRequestorR1`, …), then:

| Key | Value |
|---|---|
| `hardwareType`, `placeholderUnitPrice`, `quantity`, `estimatedTotal`, `requestedFor`, `description`, `deliveryAddress`, `neededBy`, `justification` | The revised values (all sent, changed or not) |
| `status` | `"RESUBMITTED"` |
| `revisionRound` | `1` |
| `changedFields` | Comma-separated names of the fields that changed (`""` if none) |
| `resubmittedAt` | ISO 8601 `+08:00` |

- Keys that already exist keep their position; new keys are appended. The JSON stays flat.
- The value is a string (`JSON.stringify`), as the output is `json_string`.
- Outbound log: call **C**, name "Complete task REQUESTER_REVISION (round 1)", no token.

## 7. Simulated-Opus mode and seed

- After the HOD returns in round 1, the simulator sends a `RETURNED_R1` dispatch (inputs as in 3.2,
  `sim://` callback) through the same handler, instead of `TASK_CREATED (REQUESTER_REVISION)`.
- After resubmit, the callback is logged, not sent; then the simulator sends the `WITH_HOD_R2`
  off-platform task dispatch (spec 04, section 7), with the revision's Response JSON as input.
- `TASK_CREATED (REQUESTER_REVISION)` sent to `/api/opus/events` is rejected with 409, like round-1
  `HOD_SR_REVIEW` in spec 02.
- Seed: SR-1031 (returned in round 1) gets an `opustask:SR-1031` record with a `sim://` callback, so
  R4 works straight after a reset.

## 8. Tests (manual)

| # | Case | Expected |
|---|---|---|
| 1 | HOD returns in round 1 (simulated) | SR `RETURNED`; dispatch `RETURNED_R1` stored; activity "Sent back to … to revise" |
| 2 | Same dispatch again | 200 `duplicate: true` |
| 3 | Dispatch for an SR that is not `RETURNED` round 0, or `hodReviewStatus` true | 409; nothing stored |
| 4 | Case ID differs from the SR's `opusCaseId` | 409 |
| 5 | HOD or IT Procurement calls resubmit | 401 |
| 6 | R4 before the task is open | Button disabled, info note; API returns 409 |
| 7 | Requester resubmits | Callback "Response JSON" = received JSON with revised fields, `status` `RESUBMITTED`, `revisionRound` 1, `changedFields`, `resubmittedAt`; SR `WITH_HOD` round 2; `opustask:` deleted |
| 8 | Callback fails | R4 shows the error; SR stays `RETURNED`; edits kept |
| 9 | `TASK_CREATED (REQUESTER_REVISION)` to `/api/opus/events` | 409 |
| 10 | Round 2 continues | HOD approves → `SELECT_VENDORS`; returns → `CANCELLED` (unchanged) |
| 11 | `npm run typecheck` | Passes |

## 9. Opus configuration (workflow v663, checked 2026-12-17 18:21 MYT)

The node was rebuilt on 2026-12-17 (its off-platform settings had been lost, so Opus never called the
portal and the requester could not resubmit). The rebuild gave it new keys; the portal's `TASKS`
entry was updated to match.

| Item | State |
|---|---|
| Input `workflow_input_6zpsbvuwa` "Input JSON" ← HOD Round 1 "Response JSON" (`workflow_output_smtuumcbw`) | Done (v663 rebuild; was `workflow_input_703kdus1s`, before that `workflow_input_lgf64v4pv`). The rebuild first mapped it to the HOD node's *input* (`workflow_input_iv334dzo7`, the AI review JSON); remapped to the output on 2026-12-17 (revision 80, **save the workflow** in the Builder) |
| Input `workflow_input_vq23cnzhg` "Case ID" ← workflow input `workflow_input_jqbe3hpl4` | Done (was `workflow_input_9820ax0pd`, before that `workflow_input_zrd2fs2fq`) |
| Output `workflow_output_vh2sl0zm6` "Response JSON" (`json_string`, not nullable) | Done (was `workflow_output_x626gthil`, before that `workflow_output_vq8z9k298`) |
| Off-platform task, handler `human_task` | Done |
| Webhook URL `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=RETURNED_R1`, `POST`, header `x-api-key: {OPUS_EVENTS_API_KEY}`, expected output `workflow_output_vh2sl0zm6` | Done (v663) |
| Map "Response JSON" into "Approve Procurement Request - Round 2" | Done (`workflow_input_oia910jgk` ← `workflow_output_vh2sl0zm6`; spec 04) |

## 10. Open questions

Answered 2026-12-15:

1. **Round-1 HOD keys in the revised JSON.** The revised SR keeps `hodReviewStatus: false` and
   `commentToRequestorR1` from round 1 unchanged. The round-2 HOD decision uses **round-2 keys**
   (`hodReviewStatusR2` and `commentToRequestorR2`, always sent), so round 1's values are
   never overwritten. The round-2 "Route Path Checker" must read `hodReviewStatusR2`, not
   `hodReviewStatus`. Fixed in `specs/04-spec-approveServiceRequestR2.md`, section 6.

No questions are open.
