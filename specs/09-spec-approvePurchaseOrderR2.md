# 09 · Approve purchase order, second review (Opus off-platform task)

| | |
|---|---|
| Spec id | `09-spec-approvePurchaseOrderR2` |
| Status | Implemented |
| Date | 2026-12-18 |
| Follows | `specs/08-spec-revisePurchaseOrder.md` (the HOD sends the revised PO back to IT Procurement) |
| Changes | Section 10.2 call **I** and the `TASK_CREATED (PO_SECOND_REVIEW)` event of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; status model (5.1, meaning of `PO_SECOND_REVIEW`); screen P5 (second review: task check, comment required on cancel); business rule 11 (comment required to cancel); data model (9.1 `opustask:`) |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/opus/fields.ts`, `src/lib/workflow.ts` (`poReview`, `hodPoRevision`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/app/(app)/itp/po/[poId]/page.tsx`, `src/components/screens/PoReview.tsx`, `src/app/api/demo/simulate/route.ts`, `src/lib/seed/data.ts`, `README.md`, `CLAUDE.md` |
| Samples | `samples/spec09/Approve Purchase Order - Round 2 - Input JSON.json` (the revision's Response JSON that Opus sends), `samples/spec09/Approve Purchase Order - Round 2 - Output JSON - Approved.json` and `… - Output JSON - Cancelled.json` (Response JSON the portal returns for Approve and for Cancel) |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v715, read through the Opus MCP on 2026-12-18 01:31 MYT (section 10; first read at v713) |

## 1. Goal

When the HOD sends the revised PO back (spec 08), Opus moves on to the off-platform task **"Approve
Purchase Order - Round 2"** and calls the portal with the revision's Response JSON. The portal then:

1. stores the task and its callback (same mechanism as specs 02 to 08);
2. leaves the SR in **PO second review** (`PO_SECOND_REVIEW`, already set by the revision callback) and
   opens the second review on P5 for IT Procurement;
3. when IT Procurement approves or cancels the PO on P5, completes the Opus task by calling its
   callback. The "Response JSON" is the input JSON with a `secondReview` object (decision, comment,
   reviewer, the fields IT Procurement edited) and the decision applied to `purchaseOrder`;
4. once Opus accepts, stores the decision. **Approve:** PO `APPROVED`, SR `COMPLETED`. **Cancel:** PO
   `CANCELLED`, SR `CANCELLED`.

This replaces the `TASK_CREATED (PO_SECOND_REVIEW)` event and call I to the placeholder
`/tasks/{id}/complete` URL. It is the last human step of the workflow, so after this spec every human
decision is an off-platform task.

## 2. Flow

```
H3 Send to IT Procurement ─▶ callback 200 (spec 08) ─▶ SR: PO_SECOND_REVIEW, PO: SECOND_REVIEW
Opus workflow: Purchase Order Revision ─▶ Off-platform task "Approve Purchase Order - Round 2"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=PO_SECOND_REVIEW   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state, revision decision, PO
        2. store task + callback; activity
        3. reply 200 within 15 s
                        │
IT Procurement (P5) ── edit fields, Approve PO / Cancel PO ─▶ POST /api/po/{poId}/review   (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_hbgcefghl }, status: "success" }   (section 6)
                        │ 5. on Opus 200: PO and SR updated
                        ▼
Opus workflow resumes ─▶ Route Path Checker ─┬─ true  (APPROVE) ─▶ Summary ─▶ Output
                                             └─ false (CANCEL)  ─▶ Output
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=PO_SECOND_REVIEW
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value (named, like
the others, after the status the SR is in while the task is open):

| `taskType` | Task | SR must be |
|---|---|---|
| `PO_SECOND_REVIEW` | IT Procurement's second review of the PO the HOD revised ("Approve Purchase Order - Round 2") | `PO_SECOND_REVIEW`, no open task |

The webhook URL is already set in Opus (v715, section 10).

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_6e3o96o49` | `json_string` | Reviewed Purchase Order | The revision's Response JSON, as in the input sample. Source: "Purchase Order Revision" `workflow_output_nj1t6dsu5` (spec 08, section 6) |
| Input | `workflow_input_0qtp672qu` | `str` | Case ID | The Opus case id (workflow input `workflow_input_jqbe3hpl4`). Not nullable (mapped in v715) |
| Output | `workflow_output_hbgcefghl` | `json_string` | Approved Purchase Order | Filled by the portal when IT Procurement decides (section 6). The only output, listed as the expected output |

Add to the `TASKS` table in `src/lib/opus/tasks.ts`:

```ts
// spec 09: "Approve Purchase Order - Round 2", IT Procurement's second review after the HOD's revision
PO_SECOND_REVIEW: {
  node: "Approve Purchase Order - Round 2", srInput: "workflow_input_6e3o96o49",
  caseInput: "workflow_input_0qtp672qu", output: "workflow_output_hbgcefghl", taskType: "PO_SECOND_REVIEW", revisionRound: -1,
},
```

- The stored task type is the existing `PO_SECOND_REVIEW`. `revisionRound: -1`: any round; the stored
  task takes the SR's. `taskConfigFor(task)` returns `TASKS.PO_SECOND_REVIEW` for task type
  `PO_SECOND_REVIEW`.
- `isPoSecondReviewTask(t)` (new, like `isPoReviewTask`): `!!t && t.taskType === "PO_SECOND_REVIEW"`.
- The input carries a top-level `requestId`, so `readDispatch` finds it as it does today. The value may
  arrive as a string or an object; code fences are stripped as today.
- `DISPATCH_TASK_TYPES` gains `PO_SECOND_REVIEW`.

### 3.3 Fields the portal reads from the input JSON

| Key | Use |
|---|---|
| `requestId` | Finds the SR |
| `revision.decision` | Must be `SUBMIT_REVISION` (case ignored) |
| `purchaseOrder.poId` | Must be the SR's PO (`sr:{requestId}:po`) |
| `purchaseOrder.requestId` | If present, must equal the top-level `requestId` |
| `purchaseOrder.deliveryAddress`, `neededBy`, `justification` | Compared with the stored PO; a difference is logged as a warning (no error) |

The portal **does not** take PO values from the input. The input is the portal's own revision Response
JSON, and the stored PO stays the source of truth. `review` is not checked: the revision already checked
it (spec 08, 3.3). Every key, including unknown ones, stays in the task's stored input, so the Response
JSON returns it (section 6).

### 3.4 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_hbgcefghl` | 422 |
| SR `status` is `PO_SECOND_REVIEW` | 409 `"{requestId} is not waiting for the PO second review"` |
| `revision` is an object with `decision` `SUBMIT_REVISION` | 409 `"{requestId} was not revised by the HOD"` |
| `purchaseOrder` is an object | 422 `"No purchase order"` |
| `purchaseOrder.poId` is not empty | 422 `"poId is required"` |
| `purchaseOrder.requestId` (when present) equals `requestId` | 422 `"The purchase order is for another request"` |
| `poId` is the SR's PO | 409 `"{poId} is not the PO of {requestId}"` |
| The stored PO's `status` is `SECOND_REVIEW` | 409 `"{poId} is not waiting for the second review"` |
| An open task already exists for the SR with another `execution_id` | 409 `"{requestId} already has an open Opus task"` |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02. The SR may still
carry an `openTaskId` from an old `TASK_CREATED (PO_SECOND_REVIEW)` event with no `opustask:` record (e.g.
the seed before this spec); that does not count as an open task.

On success, in **one transaction**:

- SR: `openTaskId = execution_id`, `openTaskType = PO_SECOND_REVIEW`, `taskCreatedAt = now`,
  `updatedAt = now`. `status` stays `PO_SECOND_REVIEW`. The PO is not changed.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `PO_SECOND_REVIEW`, `revisionRound` =
  the SR's, `srInput` = the input JSON as received.
- Activity: `PO sent to IT Procurement for second review` (actor `Opus`, `OPUS`), comment `""` (the text
  the `TASK_CREATED` event writes today).

## 4. Status and labels

No new status. `PO_SECOND_REVIEW` now means "the HOD sent the revision; IT Procurement reviews it once
Opus opens the second-review task".

| Code | Meaning | Requester label | Staff label | Owner of next step |
|---|---|---|---|---|
| `PO_SECOND_REVIEW` | HOD sent the revision; IT Procurement second review (task opened by Opus) | With IT Procurement (unchanged) | PO second review (unchanged) | IT Procurement |
| `COMPLETED` | PO approved (unchanged) | Completed | Completed | — |
| `CANCELLED` | Returned twice by the HOD, or PO cancelled in the second review (unchanged) | Cancelled | Cancelled | — |

Views, badges and queue rows do not change.

## 5. Second review (screen P5)

### 5.1 Who can act

- Only the **IT Procurement** role (unchanged: `apiUser("itp")`). Requester and HOD get 401.
- Only while `status = PO_SECOND_REVIEW` and `opustask:{requestId}` exists with `taskType`
  `PO_SECOND_REVIEW`. Otherwise 409 `"{poId} is not waiting for your review"`.

### 5.2 P5 changes

- The page (`itp/po/[poId]/page.tsx`) passes `taskOpen` = true when the SR is in `PO_FIRST_REVIEW` with
  `isPoReviewTask`, or in `PO_SECOND_REVIEW` with `isPoSecondReviewTask`. Only the boolean goes to the
  screen. Never the task record, the callback URL or the token.
- `PO_SECOND_REVIEW` with no open task (Opus has not dispatched yet): chip "Second review", the "Back from
  {hodName}" card with the HOD's comment and changed fields, PO fields read-only, info note "Opus hasn't opened the PO second review yet. Refresh in a
  moment." and no decision buttons.
- **Comment.** The second-review field becomes "Comment" with the helper text "Required if you cancel
  the PO. Optional when you approve." (section 9, item 1). The screen checks it before it opens the
  Cancel confirmation.
- Otherwise P5 is unchanged: the HOD's revision and comment with changed fields marked, the same
  editable fields (`ITP_PO_FIELDS`), PO total card, **Cancel PO** (confirmation required) and **Approve
  PO**.

### 5.3 Processing

`POST /api/po/{poId}/review`, body `{ decision, comment, fields }` (unchanged). In the second review
`decision` is `APPROVE` or `CANCEL`; `SEND_TO_HOD` stays 422 as today. `poReview(user, poId, …)`:

1. validates as today (status, decision, needed-by date, edits via `applyItpEdits` on approve) and
   checks the task (5.1). **New:** a comment is required for `CANCEL`: 422 `"A comment is required to
   cancel the PO"`, field `comment` `"Say why the PO is cancelled"`;
2. builds the next PO as today. **Approve:** the edits, `status = APPROVED`, `approvedBy`,
   `approvedAt = now`; the PDF is stored before the callback (`storePoPdf`), as in spec 07.
   **Cancel:** edits are discarded (as today), `status = CANCELLED`, `cancelComment` = the comment;
3. **calls the Opus callback first** (section 6), so nothing is written unless Opus accepts;
4. on Opus 200, in one transaction (as today):
   - `po:{poId}`: the next PO;
   - SR: Approve → `COMPLETED`; Cancel → `CANCELLED`. Both: `openTaskId = ""`, `openTaskType = ""`,
     `updatedAt = now`; delete `opustask:{requestId}`;
   - activity, actor = the user. Approve: `PO approved by {name} · {poId}`, comment = the comment and
     `Edited: {fields}` joined with `" · "` (either may be empty; the comment is new here, as in the
     first review). Cancel: `PO cancelled by {name} · {poId}`, comment = the comment (unchanged);
5. returns `{ requestId, poId, status }`.

Callback errors map to the same responses as spec 02, section 5.3, with a new `what` value:
`callbackApiError(e, srId, "PO second review")`. 409 when Opus no longer waits, 500 when the output is
not declared, 502 otherwise. Nothing is written when the callback fails; IT Procurement can try again.

Call **I** (`callOpus("I", …)` with the flat payload) is removed, and with it `poPayload()`, which only
call I uses. `callOpus` stays for call E (close RFQ).

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_hbgcefghl": "{\"requestId\":\"SR-1051\",\"review\":{ … },\"revision\":{ … },\"secondReview\":{\"round\":\"SECOND\",\"decision\":\"APPROVE\", … },\"purchaseOrder\":{\"poId\":\"PO-DRAFT-1051\", … ,\"status\":\"APPROVED\", … }}"
  },
  "status": "success"
}
```

**"Response JSON" content** (see the output samples): the **input JSON exactly as received**, every
top-level key unchanged (`review` and `revision` included), except:

| Key | Change |
|---|---|
| `secondReview` | Inserted after `revision` (after `review` if there is no `revision`, after `requestId` if there is neither) (6.1). If a received key is named `secondReview`, the portal's value wins |
| `purchaseOrder` | The received object with the keys of 6.2 changed in place; every other key and value as received |

### 6.1 `secondReview`

| Key | Value |
|---|---|
| `round` | `"SECOND"` |
| `decision` | `"APPROVE"` or `"CANCEL"` |
| `comment` | The comment as entered, trimmed; `""` if none (approve only) |
| `reviewedBy` | `{ "name", "email", "role": "IT Procurement" }` of the user |
| `reviewedAt` | `now`, ISO 8601 with `+08:00`; the same value as `approvedAt` on approve |
| `editedFields` | Approve: array of `{ "field", "before", "after" }`, built as in spec 07, 6.1 (IT Procurement's second-review edits, plus `accountAssignment` when a unit-price edit changes it; `before` = the stored value after the HOD's revision). `[]` when nothing was edited. Cancel: always `[]` (edits are discarded) |

### 6.2 `purchaseOrder` keys the portal sets

| Key | Approve | Cancel |
|---|---|---|
| Edited fields (`ITP_PO_FIELDS`), `vendorName`, `vendorEmail`, `accountAssignment` | New values | Unchanged |
| `subtotal`, `sst`, `total` | Portal's totals | Unchanged |
| `status` | `"APPROVED"` | `"CANCELLED"` |
| `approvedBy`, `approvedAt` | User name, `reviewedAt` | Unchanged (`""`) |
| `pdfPath` | What `storePoPdf` returned (the Blob URL; `""` without Blob). The sample's `po/PO-DRAFT-1051.pdf` is only an example | Unchanged (`""`) |
| `cancelComment` | Unchanged (`""`) | The comment |
| `editedFields` | Comma-separated second-review edits (`", "`), as stored (`applyItpEdits` replaces the first review's list) | Unchanged |

`itpComment*`, `hodComment`, `hodRevisedAt`, `hodChangedFields` and `beforeHod` stay as received.

- **Not flat:** `review`, `revision`, `secondReview` (with `reviewedBy` and `editedFields`) and
  `purchaseOrder` (with `beforeHod`) are objects, an agreed exception to section 10.1 (like specs 05 to
  08). They are inside a string output, so `flatten()` is not used for this call.
- The value is a string (`JSON.stringify`), as the output is `json_string`. Values in `output_data` are
  bare.
- New function `completePoSecondReview(task, secondReview, poChanges)` in `src/lib/opus/tasks.ts`, built
  like `completePoRevision`. It returns the Response JSON. In `workflow.ts`, `poReviewOutput` takes the
  round (`FIRST` or `SECOND`) and `poChanges` handles `CANCEL`, so the first and second review share them.
- Outbound log: call **I**, name "Complete task PO_SECOND_REVIEW", `path` = `POST` + the callback URL path
  (`sim://callback/{execution_id}` in simulated mode), no token.

## 7. Simulated-Opus mode and seed

- `hodPoRevision` passes the revision's Response JSON (returned by `completePoRevision`) to
  `simulateAfterPoRevision(requestId, response)`, which no longer emits `TASK_CREATED (PO_SECOND_REVIEW)`.
  It calls the new `simulatePoSecondReviewTaskDispatch(requestId, response)`, which sends a
  `PO_SECOND_REVIEW` dispatch through `handleTaskDispatch` with that Response JSON as input.
- Without a Response JSON (e.g. an SR moved to `PO_SECOND_REVIEW` by an old event), the input is rebuilt
  from the stored PO with `poRevisedJson(po, reviewerEmail, hodEmail)` (`src/lib/opus/fields.ts`):
  `poSentToHodJson(…)`'s `requestId` and `review`, a `revision` (`HOD_REVISION`, `SUBMIT_REVISION`,
  `hodComment`, the HOD, `hodRevisedAt`, `editedFields` from `hodChangedFields` with `before` from
  `beforeHod` and `after` from the PO) and the PO with `status SECOND_REVIEW`.
- `POST /api/demo/simulate` (action `advance`) on a `PO_SECOND_REVIEW` SR with no open task calls
  `simulatePoSecondReviewTaskDispatch`.
- On Approve or Cancel, the callback is logged, not sent (`result: "Simulated Opus: task completed"`).
  Then `simulateAfterPoSecondReview(requestId, decision)` does what call I does today: Approve →
  `CASE_ENDED (COMPLETED, "PO approved in second review")`; Cancel → `CASE_ENDED (CANCELLED, "PO
  cancelled in second review")`. The SR already has its final status, so the event only adds its
  activity, as after the first review's Approve.
- `simulateCall` drops its `H` case (no longer used).
- `TASK_CREATED (PO_SECOND_REVIEW)` sent to `/api/opus/events` is rejected with 409,
  `"The PO second review is an off-platform task: send it to POST /api/opus/tasks?taskType=PO_SECOND_REVIEW"`.
  `TASK_CREATED` is then rejected for every task type; its handler stays (section 9, item 3).
- Seed: SR-1035 (PO second review) gets an `opustask:SR-1035` record (`taskType` `PO_SECOND_REVIEW`, its
  `revisionRound`, `sim://` callback, `executionId` = its `openTaskId`). Its `srInput` is
  `poRevisedJson(po, …)` built from its seeded PO. Its activity "PO sent to IT Procurement for second
  review" is already there. Update the README's seed note and the `/api/opus/tasks` paragraph, and the
  CLAUDE.md paragraphs on `opus/tasks.ts` and on human decisions (no step uses `TASK_CREATED` + `callOpus`
  any more).

## 8. Tests (manual)

```bash
# Dispatch (live-mode shape; use an SR in PO_SECOND_REVIEW with no opustask record, its PO, and its opusCaseId)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=PO_SECOND_REVIEW' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-po2","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_6e3o96o49":{"type":"json_string","display_name":"Reviewed Purchase Order","variable_name":"workflow_input_6e3o96o49",
           "value":"{\"requestId\":\"SR-XXXX\",\"review\":{\"round\":\"FIRST\",\"decision\":\"SEND_TO_HOD\",\"comment\":\"Move delivery into January\"},\"revision\":{\"round\":\"HOD_REVISION\",\"decision\":\"SUBMIT_REVISION\",\"comment\":\"Moved to 5 Jan\",\"revisedBy\":{\"name\":\"Daniel Lim\",\"email\":\"daniel.lim@company.example\",\"role\":\"HOD\"},\"revisedAt\":\"2026-12-18T14:30:00+08:00\",\"editedFields\":[{\"field\":\"neededBy\",\"before\":\"2026-12-30\",\"after\":\"2027-01-05\"}]},\"purchaseOrder\":{\"poId\":\"PO-XXXX\",\"requestId\":\"SR-XXXX\",\"status\":\"SECOND_REVIEW\",\"neededBy\":\"2027-01-05\",\"cancelComment\":\"\",\"editedFields\":\"\"}}"},
         "workflow_input_0qtp672qu":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_0qtp672qu","value":"<opusCaseId of SR-XXXX>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-po2","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_hbgcefghl":{"type":"json_string","display_name":"Approved Purchase Order","variable_name":"workflow_output_hbgcefghl","is_nullable":true}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | Send to IT Procurement on H3 (simulated) | SR `PO_SECOND_REVIEW`; task stored (`PO_SECOND_REVIEW`, input = the revision's Response JSON); activity "PO sent to IT Procurement for second review"; P5 second review editable |
| 2 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 3 | Dispatch for an SR in another status | 409; nothing stored |
| 4 | `revision.decision` not `SUBMIT_REVISION`, or no `revision` | 409 |
| 5 | No `purchaseOrder`, empty `poId`, `purchaseOrder.requestId` mismatch | 422 |
| 6 | `poId` not the SR's PO, or the stored PO not `SECOND_REVIEW` | 409 |
| 7 | Dispatch while another task is open, or Case ID differs | 409 |
| 8 | Output `workflow_output_hbgcefghl` not declared | 422 |
| 9 | Approve with no edits and a comment | As the approved sample: `secondReview` after `revision` (`APPROVE`, the comment, `editedFields []`); `purchaseOrder.status APPROVED`, `approvedBy`, `approvedAt` = `reviewedAt`, `pdfPath`; `review`, `revision`, `itpComment*`, `hod*`, `beforeHod` as received; SR `COMPLETED`; `opustask:` deleted; activity carries the comment; P6 opens |
| 10 | Approve after changing unit price from 860 to 1,050 | `secondReview.editedFields` lists `unitPrice` and `accountAssignment`; totals recomputed in `purchaseOrder`; `editedFields "unitPrice, accountAssignment"` |
| 11 | Cancel with a comment (after editing a field) | As the cancelled sample: `decision CANCEL`, `editedFields []`, `purchaseOrder.status CANCELLED`, `cancelComment` = the comment, edited field unchanged; SR `CANCELLED`; requester sees Cancelled |
| 12 | Cancel without a comment, or Send to HOD in the second review | 422; no callback |
| 13 | Callback returns 401 / 5xx | P5 shows the error; SR stays `PO_SECOND_REVIEW`; PO unchanged; outbound log shows the attempt without the token |
| 14 | `PO_SECOND_REVIEW` SR with no open task | P5 read-only with the info note; POST `/review` returns 409; **advance** dispatches the task |
| 15 | `TASK_CREATED (PO_SECOND_REVIEW)` to `/api/opus/events` | 409 |
| 16 | Requester or HOD posts to `/review` | 401 |
| 17 | After a reset, open PO-DEMO-0039 (SR-1035) as Priya Nair | Approve works end to end; after another reset, Cancel works end to end |
| 18 | SR-1040: first review Send to HOD → revise → second review Approve | Each step works; SR `COMPLETED` |
| 19 | Specs 02–08 tests | Unchanged |
| 20 | `npm run typecheck` | Passes |

Run in simulated mode on 2026-12-18: 1, 2, 3, 4, 5, 6 (other PO), 7 (open task, Case ID), 8, 9, 10, 11,
12, 15, 16 (requester), 17, 18 and 20 pass. 13 (callback failure) needs live mode; 14 (no open task) was
checked in the code only, as simulated mode always dispatches the task.

## 9. Open questions

Answered 2026-12-18:

1. **Comment on cancel:** required. Until now the second-review comment was optional for both decisions;
   Cancel now needs one (5.2, 5.3), because `cancelComment` is the only record of why the request ended.
   Business rule 11 in the main spec gains "A comment is required to cancel." Approve keeps it optional.
2. **Approval comment:** not needed on the PO record or the PO PDF. It goes only in
   `secondReview.comment` of the Response JSON and in the activity entry (5.3, 6.1), as in the first
   review (spec 07, section 9, item 1).
3. **`TASK_CREATED`:** kept. After this spec no task type is accepted through `TASK_CREATED`, but the
   handler and the `TASK_STATUS` mapping stay (they still serve old events in the outbound log and the
   seed history). Removing them, and the calls B–I in `CallId` that are now only log labels, is left to
   a later clean-up spec.

No questions are open.

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-18 01:31 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 715, no unsaved changes; first read at v713). Relevant path:

```
Approve Purchase Order ─▶ Route Path Checker ─┬─ status true  ─▶ Summary ─▶ Output
                                              └─ status false ─▶ Purchase Order Revision ─▶ Approve Purchase Order - Round 2
                                                                   ─▶ Route Path Checker ─┬─ status true  ─▶ Summary ─▶ Output
                                                                                          └─ status false ─▶ Output
```

| Item | In the workflow | Spec |
|---|---|---|
| Review node | "Approve Purchase Order - Round 2" `1929326e-1c79-4f45-9de8-92eb22e77f07`, handler `human_task`, off-platform | Section 3 |
| Webhook | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=PO_SECOND_REVIEW`, header `x-api-key`, default timeout (v713: test URL, no header) | Section 3.1 |
| Inputs | `workflow_input_6e3o96o49` "Reviewed Purchase Order" (`json_string`, nullable) ← "Purchase Order Revision" `workflow_output_nj1t6dsu5`; `workflow_input_0qtp672qu` "Case ID" (`str`, not nullable) ← workflow input `workflow_input_jqbe3hpl4` (v713: no source) | Section 3.2 |
| Output | `workflow_output_hbgcefghl` "Approved Purchase Order" (`json_string`, nullable), the only output, listed as the expected output | Section 6 |
| Router after | "Route Path Checker" `20b87674-6d6b-4824-b4b4-757e3c6d2ef7`: route `status` (bool), true → "Summary" `9b20edbf-…`, false → "Output" (soft edge). **No inputs**; prompt "Evaluate the upstream branch result and return the boolean status decision." | Section 2 |
| Summary | "Summary" `9b20edbf-efce-471b-bcc3-50d0fd99b14e`, agent, **no inputs**, then "Output" | Not portal work |

Already in place on "Approve Purchase Order - Round 2" (v715, read 2026-12-18 01:31 MYT), nothing to do:

- Webhook `…/api/opus/tasks?taskType=PO_SECOND_REVIEW` with header `x-api-key` (set in v715).
- Input "Reviewed Purchase Order" `workflow_input_6e3o96o49` ← `workflow_output_nj1t6dsu5` (could be made
  not nullable).
- Input "Case ID" `workflow_input_0qtp672qu` ← workflow input `workflow_input_jqbe3hpl4`, not nullable
  (set in v715; closes spec 08, section 10, item 2).
- Output "Approved Purchase Order" `workflow_output_hbgcefghl`, listed as the expected output.

Changes still needed **in Opus** before this works end to end (not portal work, other nodes). Both will
be made on the Opus side (agreed 2026-12-18); the portal does not depend on them, because it sets the
final status itself when Opus accepts the callback (5.3):

1. **Router input.** "Route Path Checker" `20b87674-…` needs an input ← `workflow_output_hbgcefghl` and a
   prompt that sets `status` true when `secondReview.decision` is `APPROVE` and false when it is
   `CANCEL`. Today it has no input and cannot see the decision. (The same gap on the first router
   `eb657a62-…` is still open from spec 07.)
2. **Summary input** (optional). "Summary" has no input, so it has nothing to summarise. Give it the
   approved PO (`workflow_output_hbgcefghl`, and `workflow_output_rownq3vj2` for the first-review path) if
   the case summary should hold the PO.

No Opus changes are left for the portal team.
