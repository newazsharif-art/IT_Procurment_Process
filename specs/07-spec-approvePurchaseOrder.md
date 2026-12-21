# 07 · Approve purchase order, first review (Opus off-platform task)

| | |
|---|---|
| Spec id | `07-spec-approvePurchaseOrder` |
| Status | Implemented |
| Date | 2026-12-17 |
| Follows | `specs/06-spec-selectVendorForPurchaseOrder.md` (IT Procurement chose the vendor option; Opus drafts the PO) |
| Changes | Section 10.2 call **G**, the `PO_DRAFTED` and `TASK_CREATED (PO_FIRST_REVIEW)` events of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; status model (5.1, meaning of `PO_FIRST_REVIEW`); screen P5 (first review: optional comment on approve, task check); data model (9.1 `opustask:`) |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/workflow.ts` (`poReview`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/app/(app)/itp/po/[poId]/page.tsx`, `src/components/screens/PoReview.tsx`, `src/app/api/demo/simulate/route.ts`, `src/lib/seed/data.ts`, `README.md`, `CLAUDE.md` |
| Samples | `samples/spec07/Approve Purchase Order - Input JSON.json` (drafted PO Opus sends), `samples/spec07/Approve Purchase Order - Output JSON - Approved.json` and `… - Output JSON - Rejected.json` (Response JSON the portal returns for Approve and for Send to HOD) |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v704, read through the Opus MCP on 2026-12-17 21:25 MYT (section 10) |

## 1. Goal

After the vendor choice, the Opus agent **"Create Purchase Order"** drafts the PO. Opus then reaches the
off-platform task **"Approve Purchase Order"** and calls the portal with the drafted PO. The portal then:

1. stores the task and its callback (same mechanism as specs 02 to 06);
2. stores the drafted PO from the input (it no longer arrives as a `PO_DRAFTED` event);
3. moves the SR to **PO first review** (`PO_FIRST_REVIEW`);
4. when IT Procurement approves the PO or sends it to the HOD on P5, completes the Opus task by calling its
   callback. "Response JSON" holds a `review` object (the decision, comment, reviewer and the fields
   IT Procurement edited) and the `purchaseOrder` as received with the decision applied;
5. once Opus accepts, stores the decision: **Approve** → PO `APPROVED`, SR `COMPLETED`; **Send to HOD** →
   PO `WITH_HOD`, SR `PO_WITH_HOD`.

This replaces the `PO_DRAFTED` event, the `TASK_CREATED (PO_FIRST_REVIEW)` event and call G to the
placeholder `/tasks/{id}/complete` URL. The SR still waits in `PO_DRAFTING` while Opus drafts. The HOD
revision (call H, "Purchase Order Revision") and the second review (call I, "Approve Purchase Order -
Round 2") do not change in this spec (section 9, item 3).

## 2. Flow

```
P4 Confirm vendor ─▶ callback 200 ─▶ SR: PO_DRAFTING   (unchanged, spec 06)
Opus workflow: Create Purchase Order (AI agent drafts the PO)
           ─▶ Off-platform task "Approve Purchase Order"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=PO_FIRST_REVIEW   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state, PO
        2. store task + callback + PO; SR → PO_FIRST_REVIEW; activities
        3. reply 200 within 15 s
                        │
IT Procurement (P5) ── edit fields, Approve PO / Send to HOD ─▶ POST /api/po/{poId}/review   (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_rownq3vj2 }, status: "success" }   (section 6)
                        │ 5. on Opus 200: PO and SR updated
                        ▼
Opus workflow resumes ─▶ Route Path Checker ─┬─ true  (APPROVE)     ─▶ Summary ─▶ Output
                                             └─ false (SEND_TO_HOD) ─▶ Purchase Order Revision ─▶ …
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=PO_FIRST_REVIEW
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value (named, like
the others, after the status the SR moves to):

| `taskType` | Task | SR must be |
|---|---|---|
| `PO_FIRST_REVIEW` | IT Procurement's first review of the drafted PO ("Approve Purchase Order") | `PO_DRAFTING`, no open task |

The webhook URL is already set in Opus (v704, section 10).

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_h0a3zmbmx` | `json_string` | Purchase Order | The drafted PO, as in the input sample. Source: "Create Purchase Order" `workflow_output_87m2lwm8q` (mapped in v702; its shape is not the sample's yet, section 10 item 2) |
| Input | `workflow_input_ki614z5pq` | `str` | Case ID | The Opus case id (workflow input `workflow_input_jqbe3hpl4`). Not nullable |
| Output | `workflow_output_rownq3vj2` | `json_string` | Verified Purchase Order | Filled by the portal when IT Procurement decides (section 6). The only output, listed as the expected output |

Add to the `TASKS` table in `src/lib/opus/tasks.ts`:

```ts
// spec 07: "Approve Purchase Order", IT Procurement's first review of the drafted PO
PO_FIRST_REVIEW: {
  node: "Approve Purchase Order", srInput: "workflow_input_h0a3zmbmx",
  caseInput: "workflow_input_ki614z5pq", output: "workflow_output_rownq3vj2", taskType: "PO_FIRST_REVIEW", revisionRound: -1,
},
```

- `revisionRound: -1`: any round; the stored task takes the SR's. `taskConfigFor(task)` returns
  `TASKS.PO_FIRST_REVIEW` for task type `PO_FIRST_REVIEW` before it looks at the round.
- `isPoReviewTask(t)` (new, like `isChoiceTask`): `!!t && t.taskType === "PO_FIRST_REVIEW"`.
- The input carries a top-level `requestId`, so `readDispatch` finds it as it does today (the named input
  first, then any input with a `requestId`). The value may arrive as a string or an object; code fences
  are stripped as today.
- `DISPATCH_TASK_TYPES` gains `PO_FIRST_REVIEW`.

### 3.3 Fields the portal reads from the input JSON

| Key | Use |
|---|---|
| `requestId` | Finds the SR |
| `purchaseOrder` | Object with the `PurchaseOrder` fields (9.3), read by name |

Per `purchaseOrder` field:

| Field(s) | Rule |
|---|---|
| `poId` | Required |
| `requestId` | If present, must equal the top-level `requestId` |
| `status` | Ignored; stored as `FIRST_REVIEW` |
| `poType`, `purchasingGroup`, `plant`, `materialCode`, `itemDetails`, `quotationRef`, `quotationValidUntil`, `attachmentName` | Strings, `""` if missing or `null` |
| `companyCode` | Ignored: taken from the company reference data by the SR's `companyName` (2026-12-21). The received value is used only when the company is not found; a different value is logged as a warning |
| `costCentre` | Ignored: taken from the SR (2026-12-21). The received value is used only when the SR has none; a different value is logged as a warning |
| `vendorId` | Required; must be the vendor of the chosen option (`choice:{requestId}` → option) |
| `vendorName`, `vendorEmail` | Strings; when empty, taken from the vendor list |
| `quantity`, `unitPrice` | Numbers or numeric strings. `quantity` a whole number ≥ 1, `unitPrice` > 0 |
| `accountAssignment` | `COST_CENTRE` or `ASSET`; anything else → derived from `unitPrice` (`accountAssignmentFor`) |
| `subtotal`, `sst`, `total` | Recomputed by the portal with `poTotals(quantity, unitPrice)`. If a received value differs by more than 0.01, the portal logs a warning (no error) and uses its own |
| `deliveryAddress`, `neededBy`, `justification` | Strings; when empty, taken from the SR |
| `aiChecks` | Newline-separated string (sample). An array of strings is joined with `"\n"` |
| `draftedAt` | ISO 8601; `now` if missing or not a date |
| `approvedBy`, `approvedAt`, `pdfPath`, `itpComment`, `itpCommentBy`, `itpCommentAt`, `hodComment`, `hodRevisedAt`, `hodChangedFields`, `cancelComment`, `editedFields` | Stored as `""` whatever arrives: a new draft has no review yet |
| `beforeHod` | Stored as `null` |

Every key, including unknown ones, stays in the task's stored input, so the Response JSON returns it
(section 6).

### 3.4 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_rownq3vj2` | 422 |
| SR `status` is `PO_DRAFTING` | 409 `"{requestId} is not waiting for a PO draft"` |
| `purchaseOrder` is an object | 422 `"No purchase order"` |
| `purchaseOrder.poId` is not empty | 422 `"poId is required"` |
| `purchaseOrder.requestId` (when present) equals `requestId` | 422 `"The purchase order is for another request"` |
| A vendor choice exists and `vendorId` is the chosen option's vendor | 422 `"PO vendor {vendorId} is not the chosen vendor"` |
| `quantity` is a whole number ≥ 1 and `unitPrice` > 0 | 422 `"Check the PO quantity and unit price"` |
| Another SR's PO already uses `poId` | 409 `"{poId} belongs to another request"` |
| An open task already exists for the SR with another `execution_id` | 409 `"{requestId} already has an open Opus task"` |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02.

On success, in **one transaction**:

- PO: `po:{poId}` and `sr:{requestId}:po` (`poOps`), mapped as in 3.3, `status = FIRST_REVIEW`. If the SR
  already has a PO with another `poId` (e.g. from an old `PO_DRAFTED` event), the index moves to the new
  one; the old record stays and is no longer shown.
- SR: `status = PO_FIRST_REVIEW`, `openTaskId = execution_id`, `openTaskType = PO_FIRST_REVIEW`,
  `taskCreatedAt = now`, `updatedAt = now`.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `PO_FIRST_REVIEW`, `revisionRound` =
  the SR's, `srInput` = the input JSON as received.
- Activity: `PO drafted · {poId}` (actor `AI agent`, `AI_AGENT`), comment `""`.
- Activity: `PO sent to IT Procurement for first review` (actor `Opus`, `OPUS`), comment `""`.

The PO holds prices: it stays in staff screens. Neither activity carries a price, so requesters may see
both (as today).

## 4. Status and labels

No new status. `PO_FIRST_REVIEW` now means "Opus opened the first-review task".

| Code | Meaning | Requester label | Staff label | Owner of next step |
|---|---|---|---|---|
| `PO_DRAFTING` | Vendor chosen; AI agent drafting the PO (unchanged) | With IT Procurement | Drafting PO | Opus |
| `PO_FIRST_REVIEW` | Opus opened the first-review task; IT Procurement to review | With IT Procurement (unchanged) | PO first review (unchanged) | IT Procurement |
| `PO_WITH_HOD` | Sent to the HOD for revision (unchanged) | With HOD | PO with HOD | HOD |
| `COMPLETED` | PO approved (unchanged) | Completed | Completed | — |

Views, badges and queue rows do not change. In simulated mode, **Run PO drafting** on a `PO_DRAFTING` SR
still advances it, now through the dispatch (section 7).

## 5. First review (screen P5)

### 5.1 Who can act

- Only the **IT Procurement** role (unchanged: `apiUser("itp")`). Requester and HOD get 401.
- Only while `status = PO_FIRST_REVIEW` and `opustask:{requestId}` exists with `taskType`
  `PO_FIRST_REVIEW`. Otherwise 409 `"{poId} is not waiting for your review"`.
- The second review (`PO_SECOND_REVIEW`, call I) is unchanged and does not need a stored task.

### 5.2 P5 changes

- The page (`po/[poId]/page.tsx`) reads `opustask:{requestId}` and passes the screen only
  `taskOpen` (boolean). Never the task record, the callback URL or the token.
- `PO_FIRST_REVIEW` with no open task (e.g. an SR moved there by an old event): fields show read-only, with
  an info note "Opus hasn't opened the PO review yet. Refresh in a moment." and no decision buttons.
- **Comment.** The first-review comment field becomes "Comment" with the helper text "Required if you send
  it to {hodName}. Optional when you approve. The HOD can change only delivery address, needed by and
  justification." Approve sends it too (the approved sample has one). The client check for Send to HOD
  stays.
- Otherwise P5 is unchanged: the same editable fields (`ITP_PO_FIELDS`), PO total card, "How the AI agent
  filled this" from `aiChecks`, attached quotation, no reject button in the first review.

### 5.3 Processing

`POST /api/po/{poId}/review`, body `{ decision, comment, fields }` (unchanged). In the first review
`decision` is `APPROVE` or `SEND_TO_HOD`; `CANCEL` stays 422 as today. `poReview(user, poId, …)`:

1. validates as today (status, decision, comment required for `SEND_TO_HOD`, needed-by date, edits via
   `applyItpEdits`) and checks the task (5.1);
2. builds the next PO as today. **Approve:** `status = APPROVED`, `approvedBy`, `approvedAt = now`, and the
   PDF is stored before the callback (`storePoPdf`), because `pdfPath` goes into the Response JSON. If the
   callback then fails, the stored PDF is overwritten on the next try (same path). **Send to HOD:**
   `status = WITH_HOD`, `itpComment`, `itpCommentBy`, `itpCommentAt = now`, `beforeHod` snapshot;
3. **calls the Opus callback first** (section 6), so nothing is written unless Opus accepts;
4. on Opus 200, in one transaction (as today):
   - `po:{poId}`: the next PO;
   - SR: Approve → `COMPLETED`; Send to HOD → `PO_WITH_HOD`. Both: `openTaskId = ""`,
     `openTaskType = ""`, `updatedAt = now`; delete `opustask:{requestId}`;
   - activity, actor = the user. Approve: `PO approved by {name} · {poId}`, comment = the comment and
     `Edited: {fields}` joined with `" · "` (either may be empty). Send to HOD: `PO sent to {hodName} for
     revision`, comment = the comment (unchanged);
5. returns `{ requestId, poId, status }`.

Callback errors map to the same responses as spec 02, section 5.3, with a new `what` value:
`callbackApiError(e, srId, "PO review")`. 409 when Opus no longer waits, 500 when the output is not
declared, 502 otherwise. Nothing is written when the callback fails; IT Procurement can try again.

Call **G** (`callOpus("G", …)` with the flat payload) is removed. Call I (second review) stays.

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_rownq3vj2": "{\"requestId\":\"SR-1051\",\"review\":{\"round\":\"FIRST\",\"decision\":\"APPROVE\", … },\"purchaseOrder\":{\"poId\":\"PO-DRAFT-1051\", … ,\"status\":\"APPROVED\", … }}"
  },
  "status": "success"
}
```

**"Response JSON" content** (see the output samples): the **input JSON exactly as received**, every
top-level key unchanged, except:

| Key | Change |
|---|---|
| `review` | Inserted after `requestId` (6.1). If a received key is named `review`, the portal's value wins |
| `purchaseOrder` | The received object with the keys of 6.2 changed in place; every other key and value as received |

### 6.1 `review`

| Key | Value |
|---|---|
| `round` | `"FIRST"` |
| `decision` | `"APPROVE"` or `"SEND_TO_HOD"` |
| `comment` | The comment as entered, trimmed; `""` if none |
| `reviewedBy` | `{ "name", "email", "role": "IT Procurement" }` of the user |
| `reviewedAt` | `now`, ISO 8601 with `+08:00`; the same value as `approvedAt` or `itpCommentAt` |
| `editedFields` | Array of `{ "field", "before", "after" }`, one per field in the PO's `editedFields`, in that order: IT Procurement's edits, plus `accountAssignment` when a unit-price edit changes it. `before` is the value before the review (as stored from the dispatch), `after` the new one, numbers as numbers. `[]` when nothing was edited. `vendorName`, `vendorEmail` and the totals follow from other fields and are not listed |

### 6.2 `purchaseOrder` keys the portal sets

| Key | Approve | Send to HOD |
|---|---|---|
| Edited fields (`ITP_PO_FIELDS`), `vendorName`, `vendorEmail`, `accountAssignment` | New values | New values |
| `companyCode`, `costCentre` | The stored PO's (the portal's) values, always (2026-12-21); not editable on P5 | Same |
| `subtotal`, `sst`, `total` | Portal's totals | Portal's totals |
| `status` | `"APPROVED"` | `"WITH_HOD"` |
| `approvedBy`, `approvedAt` | User name, `reviewedAt` | Unchanged |
| `pdfPath` | What `storePoPdf` returned (the Blob URL; `""` without Blob). The sample's `po/PO-DRAFT-1051.pdf` is only an example | Unchanged |
| `itpComment`, `itpCommentBy`, `itpCommentAt` | Unchanged (an approval comment is in `review.comment` only, as in the sample) | Comment, user name, `reviewedAt` |
| `editedFields` | Comma-separated field names (`", "`), as stored | Same |

`beforeHod` is not changed in the Response JSON (the sample keeps `null`); the portal keeps its own
snapshot on the stored PO for H3.

- **Not flat:** `review`, `review.reviewedBy`, `review.editedFields` and `purchaseOrder` are objects, an
  agreed exception to section 10.1 (like specs 05 and 06). They are inside a string output, so
  `flatten()` is not used for this call.
- The value is a string (`JSON.stringify`), as the output is `json_string`. Values in `output_data` are
  bare.
- New function `completePoReview(task, review, po)` in `src/lib/opus/tasks.ts`, built like
  `completeVendorChoice`. It returns the Response JSON.
- Outbound log: call **G**, name "Complete task PO_FIRST_REVIEW", `path` = `POST` + the callback URL path
  (`sim://callback/{execution_id}` in simulated mode), no token.

## 7. Simulated-Opus mode and seed

- After the vendor-choice callback, `simulateAfterVendorChoice` no longer emits `PO_DRAFTED` and
  `TASK_CREATED (PO_FIRST_REVIEW)`. A new `simulatePoReviewTaskDispatch(requestId)` in `tasks.ts` builds
  the PO with `draftPo(…)` (the simulated Create Purchase Order, same values as today), wraps it as
  `{ requestId, purchaseOrder }` in the input sample's shape, and sends a `PO_FIRST_REVIEW` dispatch
  through `handleTaskDispatch`.
- `POST /api/demo/simulate` (action `advance`) on a `PO_DRAFTING` SR calls
  `simulatePoReviewTaskDispatch`, as it does for `SCORING`. `simulateAction` drops its `PO_DRAFTING` case.
- On Approve or Send to HOD, the callback is logged, not sent (`result: "Simulated Opus: task
  completed"`). Then the simulator does what call G does today: Approve → `CASE_ENDED (COMPLETED, "PO
  approved in first review")`; Send to HOD → `TASK_CREATED (PO_HOD_REVISION)`, so H3 keeps working
  (`simulateAfterPoReview(requestId, decision)`).
- `PO_DRAFTED` and `TASK_CREATED (PO_FIRST_REVIEW)` sent to `/api/opus/events` are rejected with 409,
  `"The drafted PO arrives with the first-review off-platform task: send it to POST /api/opus/tasks?taskType=PO_FIRST_REVIEW"`.
  `TASK_CREATED (PO_HOD_REVISION)` and `(PO_SECOND_REVIEW)` are still accepted.
- Seed: SR-1040 (PO first review) gets an `opustask:SR-1040` record (`taskType` `PO_FIRST_REVIEW`, its
  `revisionRound`, `sim://` callback). Its `srInput` is `{ requestId, purchaseOrder }` built from its
  seeded PO. Update the README's seed note and the `/api/opus/tasks` paragraph.

## 8. Tests (manual)

```bash
# Dispatch (live-mode shape; use an SR in PO_DRAFTING with no open task, its chosen vendor, and its opusCaseId)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=PO_FIRST_REVIEW' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-po1","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_h0a3zmbmx":{"type":"json_string","display_name":"Purchase Order","variable_name":"workflow_input_h0a3zmbmx",
           "value":"{\"requestId\":\"SR-XXXX\",\"purchaseOrder\":{\"poId\":\"PO-DRAFT-XXXX\",\"requestId\":\"SR-XXXX\",\"status\":\"FIRST_REVIEW\",\"poType\":\"ZIT\",\"companyCode\":\"GB01\",\"purchasingGroup\":\"002\",\"vendorId\":\"V-100234\",\"vendorName\":\"Northwind Tech Supplies\",\"vendorEmail\":\"sales@northwind.example\",\"plant\":\"KL01\",\"accountAssignment\":\"COST_CENTRE\",\"costCentre\":\"IT-1100\",\"materialCode\":\"MON-27-STD\",\"quantity\":5,\"unitPrice\":860,\"itemDetails\":\"Dell P2722H\",\"deliveryAddress\":\"Head office, Level 5\",\"neededBy\":\"2027-01-05\",\"justification\":\"Dual screens\",\"subtotal\":4300,\"sst\":344,\"total\":4644,\"quotationRef\":\"NTS-Q-2026-1051\",\"quotationValidUntil\":\"2027-01-15\",\"attachmentName\":\"NTS-Q-2026-1051.pdf\",\"aiChecks\":\"Price and quantity match the quote\",\"draftedAt\":\"2026-12-18T10:15:00+08:00\",\"beforeHod\":null}}"},
         "workflow_input_ki614z5pq":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_ki614z5pq","value":"<opusCaseId of SR-XXXX>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-po1","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_rownq3vj2":{"type":"json_string","display_name":"Verified Purchase Order","variable_name":"workflow_output_rownq3vj2","is_nullable":true}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | Confirm vendor on P4 (simulated) | SR `PO_DRAFTING` → `PO_FIRST_REVIEW`; PO stored (`FIRST_REVIEW`); task stored; activities "PO drafted · …", "PO sent to IT Procurement for first review" |
| 2 | **Run PO drafting** on a `PO_DRAFTING` SR | Same as 1 |
| 3 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 4 | Dispatch for an SR in another status | 409; nothing stored |
| 5 | No `purchaseOrder`, empty `poId`, `requestId` mismatch, vendor not the chosen one, quantity 0 or unit price 0 | 422; nothing stored |
| 6 | Dispatch while another task is open, Case ID differs, or `poId` used by another SR | 409 |
| 7 | Output `workflow_output_rownq3vj2` not declared | 422 |
| 8 | Received `subtotal` wrong | Stored with the portal's totals; warning logged |
| 9 | Dispatch with an unknown `taskType` (e.g. `O_FIRST_REVIEW`) | 422 `Unknown taskType`; nothing stored |
| 10 | Approve with no edits and no comment | Response JSON = input + `review` (`APPROVE`, `comment ""`, `editedFields []`); `purchaseOrder.status APPROVED`, `approvedBy`, `approvedAt`, `pdfPath`; SR `COMPLETED`; `opustask:` deleted |
| 11 | Approve after changing needed by, with a comment | As the approved sample: `review.editedFields [{ field: "neededBy", before, after }]`, `purchaseOrder.neededBy` new, `editedFields "neededBy"`, `itpComment ""`; activity comment "{comment} · Edited: needed by" |
| 12 | Approve after changing unit price from 860 to 1,050 | `editedFields` lists `unitPrice` and `accountAssignment` (`COST_CENTRE` → `ASSET`); totals recomputed in `purchaseOrder` |
| 13 | Send to HOD with a comment | As the rejected sample: `decision SEND_TO_HOD`, `purchaseOrder.status WITH_HOD`, `itpComment*` set, `beforeHod null`; SR `PO_WITH_HOD`; simulated: H3 opens for the HOD |
| 14 | Send to HOD without a comment, or Cancel in the first review | 422; no callback |
| 15 | Callback returns 401 / 5xx | P5 shows the error; SR stays `PO_FIRST_REVIEW`; PO unchanged; outbound log shows the attempt without the token |
| 16 | `PO_FIRST_REVIEW` SR with no open task | P5 read-only with the info note; POST `/review` returns 409 |
| 17 | `PO_DRAFTED` or `TASK_CREATED (PO_FIRST_REVIEW)` to `/api/opus/events` | 409 |
| 18 | Requester or HOD posts to `/review` | 401 |
| 19 | After a reset, open PO of SR-1040 as Priya Nair | Approve works end to end |
| 20 | Second review (SR-1035) and H3 (SR-1036) | Unchanged |
| 21 | Specs 02–06 tests | Unchanged |
| 22 | `npm run typecheck` | Passes |

## 9. Open questions

Answered 2026-12-17:

1. **Approval comment:** not needed on the PO record or the PO PDF. The optional approval comment goes only
   in `review.comment` of the Response JSON and in the activity entry (5.3, 6.2); `itpComment` stays
   empty on approve, as in the approved sample.
2. **Vendor check:** no stricter check. The dispatch checks only that the PO's vendor is the chosen
   option's vendor (3.4); unit price and quotation ref are not compared with the chosen option.
3. **Later PO steps:** "Purchase Order Revision" (HOD, input ← this node's output) and "Approve Purchase
   Order - Round 2" will be moved to off-platform tasks in the next spec. Until then the HOD revision and
   second review keep using `TASK_CREATED` + calls H and I.

No questions are open.

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-17 21:25 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 704; first read at v696). Relevant path:

```
Select Vendor for Purchase Order ─▶ Create Purchase Order ─▶ Approve Purchase Order ─▶ Route Path Checker
   ├─ status true  ─▶ Summary ─▶ Output
   └─ status false ─▶ Purchase Order Revision ─▶ Approve Purchase Order - Round 2 ─▶ Route Path Checker ─▶ …
```

| Item | In the workflow | Spec |
|---|---|---|
| Drafting node | Agent "Create Purchase Order" `46f25315-4f46-4135-909e-203d2ae325d1`. Inputs: "Selected Vendor" `workflow_input_4nu8xg30z` ← `workflow_output_njpzmo2ew` of "Select Vendor for Purchase Order" (a key that node does not have); "Hardcoded Input" `workflow_input_tdkxwpyd1` (default: a nested SR-1051 work-queue payload). Output: "Generated PO" `workflow_output_87m2lwm8q` (`json_string`). Its prompt asks for a nested `purchaseOrder` (`stage`, `fields`, `quotation`, `totals`, `aiFill`, `review`), not the input sample's shape | Section 3.3 |
| Review node | "Approve Purchase Order" `136c1668-5858-4c19-9f15-7629895900df`, handler `human_task`, off-platform | Section 3 |
| Webhook | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=PO_FIRST_REVIEW`, header `x-api-key`, default timeout | Section 3.1 |
| Inputs | `workflow_input_h0a3zmbmx` "Purchase Order" (`json_string`, nullable) ← "Create Purchase Order" `workflow_output_87m2lwm8q`; `workflow_input_ki614z5pq` "Case ID" (`str`, not nullable) ← workflow input `workflow_input_jqbe3hpl4` | Section 3.2 |
| Output | `workflow_output_rownq3vj2` "Verified Purchase Order" (`json_string`, nullable), the only output, listed as the expected output | Section 6 |
| Router | Agent "Route Path Checker" `eb657a62-47ab-4165-9224-3c2e5f490a43`: route `status` (bool), true → "Summary" `9b20edbf-…`, false → "Purchase Order Revision" `87bb1da9-…`. **No inputs**; its prompt only says "review the status from the upstream branch" | Section 2 |
| Next node (false) | "Purchase Order Revision" `87bb1da9-f271-44c9-8b8a-b7f33b56e5cb`, off-platform, input "Reviewed Purchase Order" `workflow_input_2i37gd1ee` ← `workflow_output_rownq3vj2`; output `workflow_output_nj1t6dsu5`. Same test webhook | Next spec (9, item 3) |

Already in place on "Approve Purchase Order" (v704), nothing to do:

- Webhook `…/api/opus/tasks?taskType=PO_FIRST_REVIEW` with header `x-api-key`.
- Input "Purchase Order" `workflow_input_h0a3zmbmx` ← "Create Purchase Order" `workflow_output_87m2lwm8q`
  (could be made not nullable).
- Input "Case ID" `workflow_input_ki614z5pq` ← workflow input `workflow_input_jqbe3hpl4`, not nullable.
- Output "Verified Purchase Order" `workflow_output_rownq3vj2`, listed as the expected output.

Changes still needed **in Opus** before this works end to end (not portal work, other nodes):

1. **Drafting output shape.** "Create Purchase Order" must write `workflow_output_87m2lwm8q` in the input
   sample's shape (`requestId` + a flat `purchaseOrder` with the `PurchaseOrder` fields, `aiChecks` as a
   newline-separated string), not the nested `stage` / `fields` / `totals` / `aiFill` / `review` shape
   its prompt asks for now (unchanged in v704). Clear its "Hardcoded Input" default (SR-1051, still set
   in v704) and remap "Selected Vendor" to `workflow_output_knuuy8ufm` (still `workflow_output_njpzmo2ew`
   in v704, a key that does not exist; spec 06, section 10, item 6).
2. **Router input.** Give "Route Path Checker" `eb657a62-…` an input ← `workflow_output_rownq3vj2` and a
   prompt that sets `status` to true when `review.decision` is `APPROVE` and false when it is
   `SEND_TO_HOD`. Today it has no input and cannot see the decision.
