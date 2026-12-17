# 08 · Revise purchase order, HOD (Opus off-platform task)

| | |
|---|---|
| Spec id | `08-spec-revisePurchaseOrder` |
| Status | Implemented |
| Date | 2026-12-18 |
| Follows | `specs/07-spec-approvePurchaseOrder.md` (IT Procurement sends the PO to the HOD in the first review) |
| Changes | Section 10.2 call **H** and the `TASK_CREATED (PO_HOD_REVISION)` event of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; status model (5.1, meaning of `PO_WITH_HOD`); screen H3 (task check); data model (9.1 `opustask:`) |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/opus/fields.ts`, `src/lib/workflow.ts` (`hodPoRevision`, `poReview`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/app/(app)/hod/po/[poId]/page.tsx`, `src/components/screens/HodPoRevision.tsx`, `src/app/api/demo/simulate/route.ts`, `src/lib/seed/data.ts`, `README.md`, `CLAUDE.md` |
| Samples | `samples/spec08/Purchase Order Revision - Input JSON.json` (first review's Response JSON, Send to HOD, that Opus sends), `samples/spec08/Purchase Order Revision - Output JSON.json` (Response JSON the portal returns when the HOD sends the revision) |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v713, read through the Opus MCP on 2026-12-18 01:18 MYT (section 10; first read at v706) |

## 1. Goal

When IT Procurement sends the PO to the HOD in the first review (spec 07), Opus routes to the
off-platform task **"Purchase Order Revision"** and calls the portal with the first review's Response
JSON. The portal then:

1. stores the task and its callback (same mechanism as specs 02 to 07);
2. leaves the SR in **PO with HOD** (`PO_WITH_HOD`, already set by the first review) and opens H3 for the
   HOD;
3. when the HOD sends the revision on H3, completes the Opus task by calling its callback. "Response JSON"
   is the input JSON with a `revision` object (comment, HOD, the fields changed with before and after
   values) and the revision applied to `purchaseOrder`;
4. once Opus accepts, stores the revision: PO `SECOND_REVIEW`, SR `PO_SECOND_REVIEW`.

This replaces the `TASK_CREATED (PO_HOD_REVISION)` event and call H to the placeholder
`/tasks/{id}/complete` URL. The second review (call I, "Approve Purchase Order - Round 2") does not change
in this spec (section 9, item 2).

## 2. Flow

```
P5 Send to HOD ─▶ callback 200 (spec 07) ─▶ SR: PO_WITH_HOD, PO: WITH_HOD
Opus workflow: Route Path Checker (false) ─▶ Off-platform task "Purchase Order Revision"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=PO_WITH_HOD   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state, review decision, PO
        2. store task + callback; activity
        3. reply 200 within 15 s
                        │
HOD (H3) ── edit delivery address / needed by / justification, comment ─▶ POST /api/po/{poId}/revision   (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_nj1t6dsu5 }, status: "success" }   (section 6)
                        │ 5. on Opus 200: PO and SR updated
                        ▼
Opus workflow resumes ─▶ Approve Purchase Order - Round 2 ─▶ Route Path Checker ─▶ …   (unchanged, call I)
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=PO_WITH_HOD
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value (named, like
the others, after the status the SR is in while the task is open):

| `taskType` | Task | SR must be |
|---|---|---|
| `PO_WITH_HOD` | The HOD revises the PO IT Procurement sent back ("Purchase Order Revision") | `PO_WITH_HOD`, no open task |

The webhook URL is already set in Opus (v713, section 10).

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_2i37gd1ee` | `json_string` | Reviewed Purchase Order | The first review's Response JSON, as in the input sample. Source: "Approve Purchase Order" `workflow_output_rownq3vj2` (spec 07, section 6) |
| Input | `workflow_input_livu6lcii` | `str` | Case ID | The Opus case id (workflow input `workflow_input_jqbe3hpl4`). Not nullable |
| Output | `workflow_output_nj1t6dsu5` | `json_string` | Revised Purchase Order | Filled by the portal when the HOD sends the revision (section 6). The only output, listed as the expected output |

Add to the `TASKS` table in `src/lib/opus/tasks.ts`:

```ts
// spec 08: "Purchase Order Revision", the HOD revises the PO IT Procurement sent back
PO_WITH_HOD: {
  node: "Purchase Order Revision", srInput: "workflow_input_2i37gd1ee",
  caseInput: "workflow_input_livu6lcii", output: "workflow_output_nj1t6dsu5", taskType: "PO_HOD_REVISION", revisionRound: -1,
},
```

- The stored task type is the existing `PO_HOD_REVISION`. `revisionRound: -1`: any round; the stored task
  takes the SR's. `taskConfigFor(task)` returns `TASKS.PO_WITH_HOD` for task type `PO_HOD_REVISION`.
- `isPoRevisionTask(t)` (new, like `isPoReviewTask`): `!!t && t.taskType === "PO_HOD_REVISION"`.
- The input carries a top-level `requestId`, so `readDispatch` finds it as it does today. The value may
  arrive as a string or an object; code fences are stripped as today.
- `DISPATCH_TASK_TYPES` gains `PO_WITH_HOD`.

### 3.3 Fields the portal reads from the input JSON

| Key | Use |
|---|---|
| `requestId` | Finds the SR |
| `review.decision` | Must be `SEND_TO_HOD` (case ignored) |
| `purchaseOrder.poId` | Must be the SR's PO (`sr:{requestId}:po`) |
| `purchaseOrder.requestId` | If present, must equal the top-level `requestId` |
| `purchaseOrder.deliveryAddress`, `neededBy`, `justification` | Compared with the stored PO; a difference is logged as a warning (no error) |

The portal **does not** take PO values from the input: the input is the portal's own first-review Response
JSON, and the stored PO stays the source of truth (with the portal's `beforeHod` snapshot, which the input
carries as `null`). Every key, including unknown ones, stays in the task's stored input, so the Response
JSON returns it (section 6).

### 3.4 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_nj1t6dsu5` | 422 |
| SR `status` is `PO_WITH_HOD` | 409 `"{requestId} is not waiting for a PO revision"` |
| `review` is an object with `decision` `SEND_TO_HOD` | 409 `"{requestId} was not sent to the HOD for revision"` |
| `purchaseOrder` is an object | 422 `"No purchase order"` |
| `purchaseOrder.poId` is not empty | 422 `"poId is required"` |
| `purchaseOrder.requestId` (when present) equals `requestId` | 422 `"The purchase order is for another request"` |
| `poId` is the SR's PO | 409 `"{poId} is not the PO of {requestId}"` |
| The stored PO's `status` is `WITH_HOD` | 409 `"{poId} is not with the HOD"` |
| An open task already exists for the SR with another `execution_id` | 409 `"{requestId} already has an open Opus task"` |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02.

On success, in **one transaction**:

- SR: `openTaskId = execution_id`, `openTaskType = PO_HOD_REVISION`, `taskCreatedAt = now`,
  `updatedAt = now`. `status` stays `PO_WITH_HOD`. The PO is not changed.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `PO_HOD_REVISION`, `revisionRound` =
  the SR's, `srInput` = the input JSON as received.
- Activity: `Sent to {hodName} to revise the PO` (actor `Opus`, `OPUS`), comment `""`. IT Procurement's
  own entry "PO sent to {hodName} for revision" was written by the first review (spec 07).

## 4. Status and labels

No new status. `PO_WITH_HOD` now means "IT Procurement sent the PO to the HOD; the HOD revises it once
Opus opens the revision task".

| Code | Meaning | Requester label | Staff label | Owner of next step |
|---|---|---|---|---|
| `PO_WITH_HOD` | Sent to the HOD; HOD revising the PO (task opened by Opus) | With HOD (unchanged) | PO with HOD (unchanged) | HOD |
| `PO_SECOND_REVIEW` | HOD sent the revision; IT Procurement second review (unchanged) | With IT Procurement | PO second review | IT Procurement |

Views, badges and queue rows do not change.

## 5. HOD revision (screen H3)

### 5.1 Who can act

- Only the **HOD** of the SR (unchanged: `apiUser("hod")`, `sr.hodEmail` = the user). Requester and IT
  Procurement get 401; another HOD gets 404.
- Only while `status = PO_WITH_HOD` and `opustask:{requestId}` exists with `taskType`
  `PO_HOD_REVISION`. Otherwise 409 `"{poId} is not waiting for your revision"`.

### 5.2 H3 changes

- The page (`hod/po/[poId]/page.tsx`) reads `opustask:{requestId}` and passes the screen only
  `taskOpen` (boolean). Never the task record, the callback URL or the token.
- `PO_WITH_HOD` with no open task (Opus has not dispatched yet): title "Revise …" and chip "Revision
  requested" as today, fields read-only, info note "Opus hasn't opened the PO revision yet. Refresh in a
  moment." and no Send button.
- Otherwise H3 is unchanged: IT Procurement's comment, read-only PO details, editable delivery address,
  needed by and justification (business rule 10), optional "Comment to IT Procurement", **Send to IT
  Procurement**.

### 5.3 Processing

`POST /api/po/{poId}/revision`, body `{ deliveryAddress, neededBy, justification, comment }` (unchanged).
`hodPoRevision(user, poId, …)`:

1. validates as today (status, required fields, needed-by later than today) and checks the task (5.1);
2. builds the next PO as today: the three fields, `status = SECOND_REVIEW`, `beforeHod` = the three values
   before the revision, `hodComment`, `hodRevisedAt = now`, `hodChangedFields` (the changed fields, `", "`);
3. **calls the Opus callback first** (section 6), so nothing is written unless Opus accepts;
4. on Opus 200, in one transaction (as today):
   - `po:{poId}`: the next PO;
   - SR: `status = PO_SECOND_REVIEW`, `openTaskId = ""`, `openTaskType = ""`, `updatedAt = now`; delete
     `opustask:{requestId}`;
   - activity, actor = the user: `PO revised by {name}`, comment = the comment and `Changed: {fields}` (or
     `No field changes`) joined with `" · "` (unchanged);
5. returns `{ requestId, poId, status: "PO_SECOND_REVIEW" }`.

A revision with no field changes and no comment is allowed (section 9, item 1); `revision.editedFields` is
then `[]`.

Callback errors map to the same responses as spec 02, section 5.3, with a new `what` value:
`callbackApiError(e, srId, "PO revision")`. 409 when Opus no longer waits, 500 when the output is not
declared, 502 otherwise. Nothing is written when the callback fails; the HOD can try again.

Call **H** (`callOpus("H", …)` with the flat payload) is removed.

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_nj1t6dsu5": "{\"requestId\":\"SR-1051\",\"review\":{ … },\"revision\":{\"round\":\"HOD_REVISION\",\"decision\":\"SUBMIT_REVISION\", … },\"purchaseOrder\":{\"poId\":\"PO-DRAFT-1051\", … ,\"status\":\"SECOND_REVIEW\", … }}"
  },
  "status": "success"
}
```

**"Response JSON" content** (see the output sample): the **input JSON exactly as received**, every
top-level key unchanged (`review` included), except:

| Key | Change |
|---|---|
| `revision` | Inserted after `review` (after `requestId` if there is no `review`) (6.1). If a received key is named `revision`, the portal's value wins |
| `purchaseOrder` | The received object with the keys of 6.2 changed in place; every other key and value as received |

### 6.1 `revision`

| Key | Value |
|---|---|
| `round` | `"HOD_REVISION"` |
| `decision` | `"SUBMIT_REVISION"` (the only decision; the HOD cannot reject or cancel the PO) |
| `comment` | The comment as entered, trimmed; `""` if none |
| `revisedBy` | `{ "name", "email", "role": "HOD" }` of the user |
| `revisedAt` | `now`, ISO 8601 with `+08:00`; the same value as `hodRevisedAt` |
| `editedFields` | Array of `{ "field", "before", "after" }`, one per changed field, in the order `deliveryAddress`, `neededBy`, `justification`. `before` is the stored value before the revision, `after` the new one. `[]` when nothing changed |

### 6.2 `purchaseOrder` keys the portal sets

| Key | Value |
|---|---|
| Changed fields (`deliveryAddress`, `neededBy`, `justification`) | New values. Unchanged fields stay as received |
| `status` | `"SECOND_REVIEW"` |
| `hodComment` | The comment |
| `hodRevisedAt` | `revisedAt` |
| `hodChangedFields` | Comma-separated changed field names (`", "`), `""` if none |
| `beforeHod` | `{ "deliveryAddress", "neededBy", "justification" }`: all three values before the revision (sample) |

Every other key (`itpComment*`, totals, `editedFields` of the first review, …) stays as received.

- **Not flat:** `review`, `revision`, `revision.revisedBy`, `revision.editedFields`, `purchaseOrder` and
  `purchaseOrder.beforeHod` are objects, an agreed exception to section 10.1 (like specs 05 to 07). They
  are inside a string output, so `flatten()` is not used for this call.
- The value is a string (`JSON.stringify`), as the output is `json_string`. Values in `output_data` are
  bare.
- New function `completePoRevision(task, revision, poChanges)` in `src/lib/opus/tasks.ts`, built like
  `completePoReview`. It returns the Response JSON.
- Outbound log: call **H**, name "Complete task PO_HOD_REVISION", `path` = `POST` + the callback URL path
  (`sim://callback/{execution_id}` in simulated mode), no token.

## 7. Simulated-Opus mode and seed

- After the first-review callback with Send to HOD, `simulateAfterPoReview(requestId, decision, response)`
  no longer emits `TASK_CREATED (PO_HOD_REVISION)`. It calls the new
  `simulatePoRevisionTaskDispatch(requestId, response)`, which sends a `PO_WITH_HOD` dispatch through
  `handleTaskDispatch` with the first review's Response JSON as input. Approve still ends the case
  (`CASE_ENDED`).
- Without a Response JSON (e.g. an SR moved to `PO_WITH_HOD` by an old event), the input is rebuilt from
  the stored PO with `poSentToHodJson(po, reviewerEmail)` (`src/lib/opus/fields.ts`): `requestId`, a
  `review` (`FIRST`, `SEND_TO_HOD`, `itpComment`, reviewer, `itpCommentAt`, `editedFields []`) and the PO
  with `status WITH_HOD` and `beforeHod null`.
- `POST /api/demo/simulate` (action `advance`) on a `PO_WITH_HOD` SR with no open task calls
  `simulatePoRevisionTaskDispatch`.
- On Send to IT Procurement, the callback is logged, not sent (`result: "Simulated Opus: task
  completed"`). Then the simulator does what call H does today: `TASK_CREATED (PO_SECOND_REVIEW)`, so the
  second review keeps working (`simulateAfterPoRevision(requestId)`).
- `TASK_CREATED (PO_HOD_REVISION)` sent to `/api/opus/events` is rejected with 409,
  `"The PO revision is an off-platform task: send it to POST /api/opus/tasks?taskType=PO_WITH_HOD"`.
  `TASK_CREATED (PO_SECOND_REVIEW)` is still accepted.
- Seed: SR-1036 (PO with HOD) gets an `opustask:SR-1036` record (`taskType` `PO_HOD_REVISION`, its
  `revisionRound`, `sim://` callback). Its `srInput` is `poSentToHodJson(po, …)` built from its seeded PO,
  and its activity gains "Sent to Daniel Lim to revise the PO". Update the README's seed note and the
  `/api/opus/tasks` paragraph.

## 8. Tests (manual)

```bash
# Dispatch (live-mode shape; use an SR in PO_WITH_HOD with no open task, its PO, and its opusCaseId)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=PO_WITH_HOD' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-rev1","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_2i37gd1ee":{"type":"json_string","display_name":"Reviewed Purchase Order","variable_name":"workflow_input_2i37gd1ee",
           "value":"{\"requestId\":\"SR-XXXX\",\"review\":{\"round\":\"FIRST\",\"decision\":\"SEND_TO_HOD\",\"comment\":\"Move delivery into January\",\"reviewedBy\":{\"name\":\"Priya Nair\",\"email\":\"priya.nair@company.example\",\"role\":\"IT Procurement\"},\"reviewedAt\":\"2026-12-18T11:20:00+08:00\",\"editedFields\":[]},\"purchaseOrder\":{\"poId\":\"PO-XXXX\",\"requestId\":\"SR-XXXX\",\"status\":\"WITH_HOD\",\"deliveryAddress\":\"Head office, Level 5\",\"neededBy\":\"2026-12-30\",\"justification\":\"Dual screens\",\"beforeHod\":null}}"},
         "workflow_input_livu6lcii":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_livu6lcii","value":"<opusCaseId of SR-XXXX>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-rev1","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_nj1t6dsu5":{"type":"json_string","display_name":"Revised Purchase Order","variable_name":"workflow_output_nj1t6dsu5","is_nullable":true}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | Send to HOD on P5 (simulated) | SR `PO_WITH_HOD`; task stored (`PO_HOD_REVISION`, input = the first review's Response JSON); activity "Sent to {HOD} to revise the PO"; H3 editable for the HOD |
| 2 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 3 | Dispatch for an SR in another status | 409; nothing stored |
| 4 | `review.decision` not `SEND_TO_HOD`, or no `review` | 409 |
| 5 | No `purchaseOrder`, empty `poId`, `purchaseOrder.requestId` mismatch | 422 |
| 6 | `poId` not the SR's PO, or the stored PO not `WITH_HOD` | 409 |
| 7 | Dispatch while another task is open, or Case ID differs | 409 |
| 8 | Output `workflow_output_nj1t6dsu5` not declared | 422 |
| 9 | Send revision changing delivery address and needed by, with a comment | As the output sample: `revision` after `review`, `editedFields` for both fields in that order, `purchaseOrder.status SECOND_REVIEW`, `hodComment`, `hodRevisedAt`, `hodChangedFields "deliveryAddress, neededBy"`, `beforeHod` with all three old values; SR `PO_SECOND_REVIEW`; `opustask:` deleted; simulated: second review opens |
| 10 | Send revision with no changes and no comment | `revision.editedFields []`, `comment ""`, `hodChangedFields ""`; activity "No field changes" |
| 11 | Empty field or needed-by not later than today | 422 with field errors; no callback |
| 12 | Callback returns 401 / 5xx | H3 shows the error; SR stays `PO_WITH_HOD`; PO unchanged; outbound log shows the attempt without the token |
| 13 | `PO_WITH_HOD` SR with no open task | H3 read-only with the info note; POST `/revision` returns 409 |
| 14 | `TASK_CREATED (PO_HOD_REVISION)` to `/api/opus/events` | 409 |
| 15 | Requester or IT Procurement posts to `/revision` | 401 |
| 16 | After a reset, open PO-DEMO-0041 (SR-1036) as Daniel Lim | Send works end to end; then the second review (Priya Nair) approves it |
| 17 | SR-1040: first review Send to HOD → revise → second review Approve | Each step works; SR `COMPLETED` |
| 18 | Second review (SR-1035) | Unchanged |
| 19 | Specs 02–07 tests | Unchanged |
| 20 | `npm run typecheck` | Passes |

Run in simulated mode on 2026-12-18: 1, 2, 3, 4, 5 (empty `poId`), 6 (other PO), 7 (open task, Case ID),
8, 9, 14, 15 (requester), 16, 17 and 20 pass.

## 9. Open questions

Answered 2026-12-18:

1. **Revision with no changes:** allowed. The HOD may send the PO back without changing anything and
   without a comment; the comment stays optional in every case (5.3). `revision.editedFields` is then `[]`
   and `revision.comment` `""`.
2. **Second review:** "Approve Purchase Order - Round 2" (input "Reviewed Purchase Order"
   `workflow_input_6e3o96o49` ← this node's `workflow_output_nj1t6dsu5`; output "Approved Purchase Order"
   `workflow_output_hbgcefghl`) moves to an off-platform task in the next spec. Until then it keeps using
   `TASK_CREATED (PO_SECOND_REVIEW)` + call I. In live mode, the SR reaches `PO_SECOND_REVIEW` on the
   revision callback, so IT Procurement can already decide; call I still goes to the placeholder URL.

No questions are open.

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-18 01:18 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 713, no unsaved changes; first read at v706). Relevant path:

```
Approve Purchase Order ─▶ Route Path Checker ─┬─ status true  ─▶ Summary ─▶ Output
                                              └─ status false ─▶ Purchase Order Revision ─▶ Approve Purchase Order - Round 2 ─▶ Route Path Checker ─▶ …
```

| Item | In the workflow | Spec |
|---|---|---|
| Revision node | "Purchase Order Revision" `87bb1da9-f271-44c9-8b8a-b7f33b56e5cb`, handler `human_task`, off-platform | Section 3 |
| Webhook | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=PO_WITH_HOD`, header `x-api-key`, default timeout (v706: test URL, no header; v711: `taskType=PO_HOD_REVISION`) | Section 3.1 |
| Inputs | `workflow_input_2i37gd1ee` "Reviewed Purchase Order" (`json_string`, nullable) ← "Approve Purchase Order" `workflow_output_rownq3vj2`; `workflow_input_livu6lcii` "Case ID" (`str`, not nullable) ← workflow input `workflow_input_jqbe3hpl4` | Section 3.2 |
| Output | `workflow_output_nj1t6dsu5` "Revised Purchase Order" (`json_string`, nullable), the only output, listed as the expected output | Section 6 |
| Router before | "Route Path Checker" `eb657a62-47ab-4165-9224-3c2e5f490a43`: false → this node. Still no input; prompt "Evaluate the upstream branch result and return the boolean status decision." (spec 07, section 10, item 2) | Section 2 |
| Next node | "Approve Purchase Order - Round 2" `1929326e-1c79-4f45-9de8-92eb22e77f07`, input `workflow_input_6e3o96o49` ← `workflow_output_nj1t6dsu5`, output `workflow_output_hbgcefghl`, test webhook, Case ID input `workflow_input_0qtp672qu` (added in v711, **no source**) | Next spec (section 9, item 2) |

Already in place on "Purchase Order Revision" (v713), nothing to do:

- Webhook `…/api/opus/tasks?taskType=PO_WITH_HOD` with header `x-api-key`.
- Input "Reviewed Purchase Order" `workflow_input_2i37gd1ee` ← `workflow_output_rownq3vj2` (could be
  made not nullable).
- Input "Case ID" `workflow_input_livu6lcii` ← workflow input `workflow_input_jqbe3hpl4`, not nullable.
- Output "Revised Purchase Order" `workflow_output_nj1t6dsu5`, listed as the expected output.

Changes still needed **in Opus** before this works end to end (not portal work, other nodes):

1. **Router input** (from spec 07, still open in v713). "Route Path Checker" `eb657a62-…` needs an input ←
   `workflow_output_rownq3vj2` and a prompt that sets `status` false when `review.decision` is
   `SEND_TO_HOD` (true for `APPROVE`). Without an input it cannot see the decision, so this node is not
   reliably reached on Send to HOD.
2. **Second review Case ID** (for the next spec). Map "Approve Purchase Order - Round 2" input "Case ID"
   `workflow_input_0qtp672qu` ← workflow input `workflow_input_jqbe3hpl4`, as on the other task nodes.
