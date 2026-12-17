# 04 · HOD approval of a service request, round 2 (Opus off-platform task)

| | |
|---|---|
| Spec id | `04-spec-approveServiceRequestR2` |
| Status | Implemented |
| Date | 2026-12-16 |
| Follows | `specs/03-spec-reviseServiceRequestR1.md` (requester resubmitted; SR is `WITH_HOD`, `revisionRound` 1) |
| Changes | Section 10.2 call **B** (round 2) and the round-2 `TASK_CREATED (HOD_SR_REVIEW)` event of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; screen H2; labels in section 5.1 |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/workflow.ts` (`hodDecision`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/lib/rules.ts`, `src/components/screens/HodReview.tsx`, `src/lib/seed/data.ts` |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v353, read through the Opus MCP on 2026-12-16 00:39 MYT (section 10) |

## 1. Goal

After the requester resubmits (spec 03), the Opus workflow reaches the off-platform task
**"Approve Procurement Request - Round 2"**. Opus calls the portal with the revised SR. The portal then:

1. stores the task and its callback (same mechanism as specs 02 and 03);
2. keeps the SR in **Waiting for HOD approval · Round 2** (`WITH_HOD`, `revisionRound` 1) and lets
   **only the SR's HOD** approve it, or return it, which **cancels** it (this is the last round);
3. completes the Opus task by calling its callback. "Response JSON" (`workflow_output_13g3m8h3q`)
   holds the revised SR JSON that Opus sent, plus `hodReviewStatusR2` and `commentToRequestorR2`;
4. once Opus accepts, moves the SR to **Select vendors** (approved) or **Cancelled** (returned).

This replaces the round-2 `TASK_CREATED (HOD_SR_REVIEW)` event and the round-2 call B to the
placeholder `/tasks/{id}/complete` URL. After this spec, both HOD rounds use off-platform tasks.
The legacy round-2 path in `hodDecision` is removed.

## 2. Flow

```
Requester (R4) ── Resubmit ─▶ SR: WITH_HOD, revisionRound 1 (spec 03)
Opus workflow: Procurement Request Input Revision ─▶ Off-platform task "Approve Procurement Request - Round 2"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=WITH_HOD_R2   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state
        2. store task + callback; activity "Sent to {hodName} for review" · "Round 2 of 2 · final"
        3. reply 200 within 15 s
                        │
HOD (H2) ── Approve / Return and cancel + comment ─▶ POST /api/requests/{srId}/decision   (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_13g3m8h3q }, status: "success" }   (section 6)
                        │ 5. on Opus 200: SR → SELECT_VENDORS  or  CANCELLED
                        ▼
Opus workflow resumes ─▶ Route Path Checker (round 2, reads hodReviewStatusR2)
                           ├ true  ─▶ Select Vendors for RFQ
                           └ false ─▶ Output (workflow ends)
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=WITH_HOD_R2
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value:

| `taskType` | Task | SR must be |
|---|---|---|
| `WITH_HOD_R2` | HOD approval, round 2 ("Approve Procurement Request - Round 2") | `WITH_HOD`, `revisionRound` 1, no open task |

The webhook URL is already set in Opus (section 10).

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_oia910jgk` | `json_string` | Outout JSON (spelling as in Opus) | The requester revision "Response JSON" (spec 03, 6): the revised SR JSON, with AI fields, `hodReviewStatus: false`, `commentToRequestorR1`, `status: "RESUBMITTED"`, `revisionRound: 1`, `changedFields`, `resubmittedAt` |
| Input | `workflow_input_yix1gsbl2` | `str` | Case ID | The Opus case id |
| Output | `workflow_output_13g3m8h3q` | `json_string` | Response JSON | Filled by the portal on the HOD decision (section 6) |

Add to the `TASKS` table in `src/lib/opus/tasks.ts`:

```ts
// spec 04: "Approve Procurement Request - Round 2"
WITH_HOD_R2: {
  node: "Approve Procurement Request - Round 2", srInput: "workflow_input_oia910jgk",
  caseInput: "workflow_input_yix1gsbl2", output: "workflow_output_13g3m8h3q", taskType: "HOD_SR_REVIEW",
},
```

- The display name typo ("Outout") does not matter: the portal reads inputs by key.
- `WITH_HOD_R1` and `WITH_HOD_R2` share the portal task type `HOD_SR_REVIEW`. The stored task's
  `revisionRound` (0 or 1) tells them apart. `taskConfigFor(task)` picks the config from
  `taskType` + `revisionRound`. Add a `revisionRound` to each `TASKS` entry (0 for `WITH_HOD_R1` and
  `RETURNED_R1`, 1 for `WITH_HOD_R2`) and store it on the task record instead of the hard-coded `0`.

### 3.3 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_13g3m8h3q` | 422 |
| SR `status` is `WITH_HOD`, SR `revisionRound` is `1`, and SR JSON `revisionRound` is `1` | 409 `"{requestId} is not waiting for HOD approval round 2"` |
| An open task already exists for the SR with another `execution_id` | 409 `"{requestId} already has an open Opus task"` |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02.

The AI fields are **not** read again: the AI agent does not run in round 2, and the values in the JSON
are the round-1 ones that the SR already has.

On success, in **one transaction**:

- SR: `openTaskId = execution_id`, `openTaskType = HOD_SR_REVIEW`, `taskCreatedAt = now`,
  `updatedAt = now`. Status stays `WITH_HOD`, `revisionRound` stays 1.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `HOD_SR_REVIEW`,
  `revisionRound` 1, `srInput` = the revised JSON as received.
- Activity: `Sent to {hodName} for review` (actor `Opus`, `OPUS`), comment `Round 2 of 2 · final`.

## 4. Status and labels

No new status codes. The round-2 label changes so it matches round 1:

| Code | `revisionRound` | Requester label | Staff (HOD, IT Procurement) label |
|---|---|---|---|
| `WITH_HOD` | 1 | Waiting for HOD approval · Round 2 | Waiting for HOD approval · Round 2 |
| `SELECT_VENDORS` | 1 | With IT Procurement (unchanged) | Select vendors (unchanged) |
| `CANCELLED` | 1 | Cancelled (unchanged) | Cancelled (unchanged) |

- `src/lib/rules.ts`: add `WITH_HOD_R2_LABEL = "Waiting for HOD approval · Round 2"`, and in
  `statusLabel` return it for `WITH_HOD` with `revisionRound` 1. Chip colours do not change.
- Code names, and what they map to: "Waiting For HOD Approval Round 2" = `WITH_HOD` + round 1;
  "Select Vendors" = `SELECT_VENDORS`; "Cancelled" = `CANCELLED`.

## 5. HOD decision (screen H2)

### 5.1 Who can act

- Only the **HOD** role, and only the HOD named on the SR (unchanged: `apiUser("hod")` and the
  `hodEmail` check). Requester and IT Procurement get 401, another HOD gets 404.
- Only while `status = WITH_HOD`, `revisionRound = 1` and `opustask:{requestId}` exists with
  `taskType` `HOD_SR_REVIEW` and `revisionRound` 1. Otherwise 409
  `"{requestId} is not waiting for your review"`.

### 5.2 H2 changes

- `canDecide` becomes `sr.status === "WITH_HOD" && taskOpen` for **both** rounds (today round 2 does
  not need `taskOpen`). The page already passes `taskOpen` (whether the task exists, never the record).
- Round 2 with no open task yet (the short gap between resubmit and Opus's dispatch): H2 shows
  the existing note "Opus hasn't opened the approval task for this request yet. Refresh in a moment."
  and no decision buttons. The page computes `taskOpen` with `isHodTaskFor(task, sr)` (task type
  `HOD_SR_REVIEW` and the SR's `revisionRound`).
- Unchanged: the "Round 2 of 2 · final" chip, the changes panel, the round-1 comment line, the
  **Return and cancel** button and its confirmation dialog, and the AI card (round-1 AI result).
- Comment box **Comment to requester**: required to return (existing 422 rule), optional to approve.

### 5.3 Processing

`POST /api/requests/{srId}/decision` (unchanged contract). `hodDecision` sends every round through
the task path (rename `hodDecisionR1` to `hodDecisionTask`, with the round as a parameter), which:

1. validates as today (role, owner, status, decision, comment rule) and checks the task (5.1);
2. **calls the Opus callback first** (section 6), so the SR does not move unless Opus accepts;
3. on Opus 200, in one transaction:
   - APPROVE: `status = SELECT_VENDORS`, `hodApprovedAt = now`; activity `Approved by {hodName}`,
     comment = the HOD's comment;
   - RETURN: `status = CANCELLED`, `lastReturnComment = comment`, `lastReturnBy`, `lastReturnAt`;
     activity `Returned again by {hodName} · request cancelled`, comment = the HOD's comment;
   - both: `openTaskId = ""`, `openTaskType = ""`, `updatedAt = now`; delete `opustask:{requestId}`;
4. returns `{ requestId, status }`.

Callback errors map to the same responses as spec 02, section 5.3 (`callbackApiError(e, srId,
"decision")`): 409 when Opus no longer waits, 500 when the output is not declared, 502 otherwise.
Nothing is written when the callback fails; the HOD can try again.

The portal sets `CANCELLED` itself on Opus 200: the workflow's false branch goes straight to Output
and does not send the portal anything.

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_13g3m8h3q": "{\"requestId\":\"SR-1048\", … ,\"hodReviewStatus\":false,\"commentToRequestorR1\":\"Which desks are these for? …\", … ,\"status\":\"RESUBMITTED\",\"revisionRound\":1,\"changedFields\":\"quantity, estimatedTotal, justification\",\"resubmittedAt\":\"2026-12-14T15:30:00+08:00\",\"hodReviewStatusR2\":true,\"commentToRequestorR2\":\"\"}"
  },
  "status": "success"
}
```

**"Response JSON" content:** the **revised SR JSON exactly as received** in the dispatch (every key
and value unchanged, including round 1's `hodReviewStatus: false` and `commentToRequestorR1`), with
these keys appended:

| Key | Type | Value |
|---|---|---|
| `hodReviewStatusR2` | boolean | `true` = approved, `false` = returned (request cancelled). **The round-2 "Route Path Checker" must read this key**, not `hodReviewStatus` (which is still `false` from round 1): `true` → "Select Vendors for RFQ", `false` → Output |
| `commentToRequestorR2` | string | The HOD's comment. `""` when approving with no comment (always sent, as `commentToRequestorR1` is in round 1) |

- Round-1 keys are never overwritten (decided in spec 03, open question 1). If a received key has
  the same name as an added key, the added value wins.
- The value is a string (`JSON.stringify`), as the output is `json_string`. Values in `output_data`
  are bare. The JSON stays flat.
- New function `completeHodReviewR2(task, decision, comment)` in `src/lib/opus/tasks.ts`, built
  like `completeHodReviewR1`.
- Outbound log: call **B**, name "Complete task HOD_SR_REVIEW (round 2)", `path` = `POST` + the
  callback URL path (`sim://callback/{execution_id}` in simulated mode), no token.

## 7. Simulated-Opus mode and seed

- After resubmit, `simulateAfterRequesterRevisionR1` sends a `WITH_HOD_R2` dispatch (inputs as in
  3.2, `sim://` callback, SR input = the requester's revision Response JSON) through the same handler,
  instead of `TASK_CREATED (HOD_SR_REVIEW)` with `revisionRound` 1. `completeRequesterRevisionR1`
  returns the Response JSON it sent, and `resubmit` passes it on (as `hodDecision` does for spec 03).
  Simulator call C no longer emits an event.
- On the HOD decision, the callback is logged, not sent (`result: "Simulated Opus: task completed"`).
  Then the simulator emits what the workflow does next:
  - APPROVE → `TASK_CREATED (VENDOR_SELECTION)` (status already `SELECT_VENDORS`), as today;
  - RETURN → `CASE_ENDED (CANCELLED, "Returned twice by the HOD")`, as today (status already
    `CANCELLED`, so it only adds "Workflow ended · cancelled").
- `TASK_CREATED (HOD_SR_REVIEW)` sent to `/api/opus/events` is rejected with 409 for **every** round
  (today only round 0), message
  `"HOD approval is an off-platform task: send it to POST /api/opus/tasks?taskType=WITH_HOD_R1 or WITH_HOD_R2"`.
- Seed: SR-1048 (with the HOD, round 2) gets an `opustask:SR-1048` record (`taskType`
  `HOD_SR_REVIEW`, `revisionRound` 1, `sim://` callback). Its `srInput` is the revised SR JSON as
  spec 03 would send it (call A fields, round-1 AI fields, `hodReviewStatus: false`,
  `commentToRequestorR1` = `lastReturnComment`, `status: "RESUBMITTED"`, `revisionRound: 1`,
  `changedFields`, `resubmittedAt`). The seed's task filter includes `WITH_HOD` round 1, so H2 works
  straight after a reset.

## 8. Tests (manual)

```bash
# Dispatch (live-mode shape; use an SR in WITH_HOD round 1 with no open task, and its opusCaseId)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=WITH_HOD_R2' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-r2","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_oia910jgk":{"type":"json_string","display_name":"Outout JSON","variable_name":"workflow_input_oia910jgk",
           "value":"{\"requestId\":\"SR-1048\",\"status\":\"RESUBMITTED\",\"revisionRound\":1,\"quantity\":3,\"hodReviewStatus\":false,\"commentToRequestorR1\":\"Which desks are these for?\",\"changedFields\":\"quantity, estimatedTotal, justification\"}"},
         "workflow_input_yix1gsbl2":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_yix1gsbl2","value":"<opusCaseId of SR-1048>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-r2","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_13g3m8h3q":{"type":"json_string","display_name":"Response JSON","variable_name":"workflow_output_13g3m8h3q","is_nullable":false}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | Requester resubmits (simulated) | SR `WITH_HOD` round 2, label "Waiting for HOD approval · Round 2"; `WITH_HOD_R2` dispatch stored; activity "Sent to … for review" · "Round 2 of 2 · final" |
| 2 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 3 | Dispatch for an SR not in `WITH_HOD` round 1, or SR JSON `revisionRound` not 1 | 409; nothing stored |
| 4 | Dispatch while another task is open for the SR | 409; nothing stored |
| 5 | Case ID differs from the SR's `opusCaseId` | 409 |
| 6 | Output `workflow_output_13g3m8h3q` not declared | 422 |
| 7 | H2 in round 2 before the task is open | No decision buttons, info note; API returns 409 |
| 8 | Requester or IT Procurement posts a decision | 401 |
| 9 | HOD returns with no comment | 422; no callback sent |
| 10 | HOD approves | "Response JSON" = received JSON + `hodReviewStatusR2: true`, `commentToRequestorR2`; round-1 keys unchanged; SR `SELECT_VENDORS`; `opustask:` deleted |
| 11 | HOD returns and cancels | `hodReviewStatusR2: false`, `commentToRequestorR2` = the comment; SR `CANCELLED`; requester sees the comment |
| 12 | Callback returns 401 / 5xx | H2 shows the error; SR stays `WITH_HOD` round 2; outbound log shows the attempt without the token |
| 13 | `TASK_CREATED (HOD_SR_REVIEW)` with `revisionRound` 1 to `/api/opus/events` | 409 |
| 14 | After a reset, open SR-1048 as Daniel Lim | H2 shows Approve / Return and cancel; approving works end to end |
| 15 | Round 1 still works (spec 02, tests 1–11) | Unchanged |
| 16 | `npm run typecheck` | Passes |

## 9. Open questions

Answered 2026-12-16:

1. **Round-2 label:** "Waiting for HOD approval · Round 2" for `WITH_HOD` with `revisionRound` 1,
   matching round 1 (section 4).
2. **`commentToRequestorR2`:** always sent, `""` when approving with no comment, as round 1 does
   (section 6). This replaces spec 03's "if a comment is sent".
3. **Live cancel notification:** none. The workflow's false branch ends at Output and sends the
   portal nothing; the portal sets `CANCELLED` itself on callback 200 (section 5.3). No `CASE_ENDED`
   call from the Output node.
4. **Round-2 router key:** the round-2 "Route Path Checker" reads `hodReviewStatusR2`; the round-1
   router keeps reading `hodReviewStatus` (section 6, section 10 item 2).

No questions are open.

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-16 00:39 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 353, active, `valid: false`). Relevant path:

```
Procurement Request Input Revision ─▶ Approve Procurement Request - Round 2 (off-platform task)
      ─▶ Route Path Checker (round 2) ─┬ true  ─▶ Select Vendors for RFQ
                                       └ false ─▶ Output
```

| Item | In the workflow | Spec |
|---|---|---|
| Round-2 node | `fa7bd3c2-708b-46a4-a5b8-9feeb89eedd3`, handler `human_task`, off-platform | Section 3 |
| Webhook | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=WITH_HOD_R2`, header `x-api-key`, default timeout | Section 3.1 |
| Inputs | `workflow_input_oia910jgk` "Outout JSON" (`json_string`) ← revision node `workflow_output_vh2sl0zm6`; `workflow_input_yix1gsbl2` "Case ID" (`str`) ← workflow input `workflow_input_jqbe3hpl4` | Section 3.2 |
| Output | `workflow_output_13g3m8h3q` "Response JSON" (`json_string`, not nullable), listed as the expected output | Section 6 |
| Router after the node | Agent "Route Path Checker" `62fc2148-3f4f-4900-ba02-0a390cd60f3a`, boolean route `Status` (true → "Select Vendors for RFQ", false → Output) | `hodReviewStatusR2` (6) |

Changes needed **in Opus** before this works end to end (not portal work):

1. ~~Map the round-2 router~~ Done in v359: input `workflow_input_3g17thjhl` "Response JSON"
   (`json_string`) ← "Approve Procurement Request - Round 2" `workflow_output_13g3m8h3q`.
2. ~~Router prompt~~ Done in v359: the system and user prompts set `Status` from `hodReviewStatusR2`
   (missing or unreadable → `false`) and explicitly ignore round 1's `hodReviewStatus` and
   `commentToRequestorR1`.
3. **Activate handlers.** The round-2 router still reports handler status `inactive` (v359), as does
   "Procurement Request Input Revision" (spec 03, 9). Check both in the Builder.
4. **Later steps (outside this spec).** "Select Vendors for RFQ" has handler `agent_basic` and no
   inputs, so the approved path stops there until the vendor-selection spec.
