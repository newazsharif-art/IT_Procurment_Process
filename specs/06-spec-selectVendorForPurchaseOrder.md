# 06 · Select vendor for purchase order (Opus off-platform task)

| | |
|---|---|
| Spec id | `06-spec-selectVendorForPurchaseOrder` |
| Status | Implemented |
| Date | 2026-12-17 |
| Follows | `specs/05-spec-selectVendorsForRfq.md` (RFQ sent; vendors quote; the RFQ closes and the AI agent scores the options) |
| Changes | Section 10.2 call **F**, the `QUOTE_OPTION_SCORED` and `TASK_CREATED (VENDOR_CHOICE)` events of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; status model (5.1, meaning of `SCORES_READY`); screen P4 (choice reason removed); business rule 8 (removed); data model (9.1 `opustask:`, 9.3 `VendorChoice`) |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/workflow.ts` (`confirmVendor`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/lib/opus/client.ts` (call F label), `src/lib/rules.ts` (`CHOICE_REASONS` removed), `src/lib/types.ts` (`VendorChoice`), `src/app/api/demo/simulate/route.ts`, `src/app/api/requests/[srId]/choice/route.ts`, `src/app/(app)/itp/requests/[srId]/quotations/page.tsx`, `src/components/screens/Quotations.tsx`, `src/lib/views.ts`, `src/lib/seed/data.ts`, `README.md` |
| Samples | `samples/spec06/Select Vendor for Purchase Order - Input JSON.json` (scored options Opus sends), `samples/spec06/Select Vendor for Purchase Order - Output JSON.json` (Response JSON the portal returns) |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v693, read through the Opus MCP on 2026-12-17 19:42 MYT (section 10) |

## 1. Goal

When the RFQ closes, the Opus agent **"Assess Vendor Quotations"** scores every quoted option. Opus then
reaches the off-platform task **"Select Vendor for Purchase Order"** and calls the portal with the scored
options. The portal then:

1. stores the task and its callback (same mechanism as specs 02 to 05);
2. stores the scored options for P4 (they no longer arrive as one `QUOTE_OPTION_SCORED` event each);
3. moves the SR to **Scores ready** (`SCORES_READY`);
4. when IT Procurement confirms an option on P4 (no reason is asked any more), completes the Opus task by calling its
   callback. "Response JSON" holds the received JSON with `options` replaced by `selectedOption`, the
   chosen option exactly as Opus sent it;
5. once Opus accepts, records the choice and moves the SR to **Drafting PO** (`PO_DRAFTING`).

This replaces the `QUOTE_OPTION_SCORED` events, the `TASK_CREATED (VENDOR_CHOICE)` event and call F to
the placeholder `/tasks/{id}/complete` URL. The SR still waits in `SCORING` while Opus scores; nothing
changes before that (RFQ tracker, call E, `RFQ_CLOSED`).

## 2. Flow

```
RFQ closes: deadline, all replied (Opus) or "Close RFQ now" (P3, call E) ─▶ SR: SCORING   (unchanged)
Opus workflow: Quotation Received List ─▶ Assess Vendor Quotations (scores every option)
           ─▶ Off-platform task "Select Vendor for Purchase Order"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=SCORES_READY   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state, RFQ id, options
        2. store task + callback + options; SR → SCORES_READY; activities
        3. reply 200 within 15 s
                        │
IT Procurement (P4) ── pick option, Confirm vendor ─▶ POST /api/requests/{srId}/choice   (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_knuuy8ufm }, status: "success" }   (section 6)
                        │ 5. on Opus 200: choice stored, SR → PO_DRAFTING
                        ▼
Opus workflow resumes ─▶ Create Purchase Order ─▶ Approve Purchase Order ─▶ …
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=SCORES_READY
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value (named, like
the others, after the status the SR moves to):

| `taskType` | Task | SR must be |
|---|---|---|
| `SCORES_READY` | Choosing the vendor option for the PO ("Select Vendor for Purchase Order") | `SCORING` (or `WAITING_FOR_QUOTES`, 3.4), no open task |

The webhook URL is already set in Opus (v693, section 10).

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_dt0nprme7` | `json_string` | List of Shortlisted Vendors with Score | The scored options, as in the input sample. Source: "Assess Vendor Quotations" (not mapped yet, section 10) |
| Input | `workflow_input_8k70zq1v0` | `str` | Case ID | The Opus case id (workflow input `workflow_input_jqbe3hpl4`) |
| Output | `workflow_output_knuuy8ufm` | `json_string` | Details of Chosen Vendors with Quotation | Filled by the portal when IT Procurement confirms (section 6). The only output, listed as the expected output |

Add to the `TASKS` table in `src/lib/opus/tasks.ts`:

```ts
// spec 06: "Select Vendor for Purchase Order", after the AI agent scores the quotations
SCORES_READY: {
  node: "Select Vendor for Purchase Order", srInput: "workflow_input_dt0nprme7",
  caseInput: "workflow_input_8k70zq1v0", output: "workflow_output_knuuy8ufm", taskType: "VENDOR_CHOICE", revisionRound: -1,
},
```

- `revisionRound: -1`: any round; the stored task takes the SR's. `taskConfigFor(task)` returns
  `TASKS.SCORES_READY` for task type `VENDOR_CHOICE` before it looks at the round.
- `isChoiceTask(t)` (new, like `isVendorTask`): `!!t && t.taskType === "VENDOR_CHOICE"`.
- The input JSON is not an SR JSON, but it carries `requestId`, so `readDispatch` finds it as it does
  today (the named input first, then any input with a `requestId`). The value may arrive as a string
  or an object; code fences are stripped as today.
- `DISPATCH_TASK_TYPES` gains `SCORES_READY`.

### 3.3 Fields the portal reads from the input JSON

| Key | Use |
|---|---|
| `requestId` | Finds the SR |
| `rfqId` | Must equal the SR's current RFQ (`sr:{requestId}:rfq`) |
| `scoredAt` | ISO 8601. Stored as the RFQ's `scoredAt`; `now` if missing or not a date |
| `options` | Array of scored options, one object per option, with the `QuoteOption` fields (9.3): `optionId`, `rfqId`, `vendorId`, `vendorName`, `optionNumber`, `optionLabel`, `model`, `specification`, `unitPrice`, `currency`, `vsPlaceholderPercent`, `leadTimeDays`, `warrantyYears`, `validUntil`, `stock`, `quotationRef`, `attachmentName`, `score`, `scorePrice`, `scoreLeadTime`, `scoreSpecFit`, `scoreWarranty`, `scoreVendorPriority`, `scoreTerms`, `flags` |

Per option:

- Numbers may arrive as numbers or numeric strings; anything else is 0 (as `num()` in `events.ts`).
- `flags` is a comma-separated string of facts (sample). If it arrives as an array of strings, or of
  objects with a `label`, the portal joins the labels with `", "`.
- `currency` defaults to `MYR`; `optionLabel` and `flags` may be `""`.
- `optionNumber` missing or 0 → its position in the array, from 1.
- Every other key is ignored for storage but kept in the task's stored input, so it is returned
  unchanged in `selectedOption` (section 6).

The input carries no SR fields (no `revisionRound`, no HOD decision), so those checks of spec 05 do not
apply.

### 3.4 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_knuuy8ufm` | 422 |
| SR `status` is `SCORING` or `WAITING_FOR_QUOTES` | 409 `"{requestId} is not waiting for quotation scores"` |
| `rfqId` equals the SR's current RFQ | 409 `"{rfqId} is not the open RFQ for {requestId}"` |
| `options` is a non-empty array (Opus guarantees this, section 10 item 5; the check is a guard) | 422 `"No scored options"` |
| Every option has a non-empty `optionId`, unique in the list | 422 `"Every option needs a unique optionId"` |
| Every option's `rfqId` (when present) equals the top-level `rfqId` | 422 `"Option {optionId} is for another RFQ"` |
| Every option's `vendorId` is a vendor on the RFQ (`rfq:{rfqId}:vendors`) | 422 `"Option {optionId}: vendor {vendorId} was not sent this RFQ"` |
| An open task already exists for the SR with another `execution_id` | 409 `"{requestId} already has an open Opus task"` |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02.

`WAITING_FOR_QUOTES` is accepted because Opus closes the RFQ on its own (deadline or all replied) and
the live workflow may not send `RFQ_CLOSED` first. In that case the dispatch also closes the RFQ. Opus
does not send a close reason; the portal works it out from the RFQ vendors (below).

On success, in **one transaction**:

- Options: delete `rfq:{rfqId}:options`, then write one entry per option (the hash holds exactly the
  options of this dispatch; earlier `QUOTE_OPTION_SCORED` rows, if any, are replaced).
- RFQ `rfq:{rfqId}`: `scoredAt` = the input's `scoredAt`. If `closedAt` is empty (the SR was
  `WAITING_FOR_QUOTES`): `closedAt = now`, `closeReason` = `ALL_REPLIED` when every RFQ vendor is
  `RECEIVED`, else `DEADLINE`.
- SR: `status = SCORES_READY`, `openTaskId = execution_id`, `openTaskType = VENDOR_CHOICE`,
  `taskCreatedAt = now`, `updatedAt = now`.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `VENDOR_CHOICE`, `revisionRound` =
  the SR's, `srInput` = the input JSON as received.
- Activity, only when the RFQ was still open: `RFQ closed · all vendors replied` or
  `RFQ closed · quote deadline passed` (actor `Opus`, `OPUS`), comment `N of M vendors replied`.
- Activity: `Quotations scored · N options` (actor `AI agent`, `AI_AGENT`, internal), comment `""`.
- Activity: `Sent to IT Procurement to choose the vendor` (actor `Opus`, `OPUS`), comment `""`.

Options hold prices and scores: they stay server-side and in staff screens only. `visibleActivity()`
already hides internal entries from requesters; the two other activities carry no prices.

## 4. Status and labels

No new status. `SCORES_READY` now means "Opus opened the vendor-choice task".

| Code | Meaning | Requester label | Staff label | Owner of next step |
|---|---|---|---|---|
| `SCORING` | RFQ closed; AI agent scoring (unchanged) | Waiting for quotes | AI scoring | Opus |
| `SCORES_READY` | Opus opened the vendor-choice task; IT Procurement to choose | With IT Procurement (unchanged) | Scores ready (unchanged) | IT Procurement |
| `PO_DRAFTING` | Vendor chosen; AI agent drafting the PO (unchanged) | With IT Procurement | Drafting PO | Opus |

Views, badges and queue rows do not change. In simulated mode the **Score now** button on the work
queue and on P3 still advances `SCORING`, now through the dispatch (section 7).

## 5. Vendor choice (screen P4)

### 5.1 Who can act

- Only the **IT Procurement** role (unchanged: `apiUser("itp")`). Requester and HOD get 401.
- Only while `status = SCORES_READY` and `opustask:{requestId}` exists with `taskType` `VENDOR_CHOICE`.
  Otherwise 409 `"{requestId} is not waiting for a vendor choice"`.

### 5.2 P4 changes

- The page (`quotations/page.tsx`) reads `opustask:{requestId}` and passes the screen only `taskOpen`
  (boolean). Never the task record, the callback URL or the token.
- `SCORES_READY` with no open task (e.g. an SR moved there by an old event): the table and breakdown show
  read-only, with an info note "Opus hasn't opened the vendor choice yet. Refresh in a moment." and no
  **Confirm vendor** button.
- **Choice reason removed.** The "Your choice" panel loses the reason chips (Best price, Fastest
  delivery, Preferred brand, Other) and the Other text field. It keeps the picked vendor · option and
  qty × unit price = total (excl. SST), the note "The AI agent drafts the PO next." and **Confirm vendor**,
  which is enabled once an option is picked. After the choice, the panel shows vendor · option, the total
  and "Chosen by {chosenBy}, {chosenAt}" (no "Reason: …").
- Otherwise P4 is unchanged: options come from `rfq:{rfqId}:options` as today (now written by the
  dispatch), default sort by vendor name, score breakdown, flags.
- Sub-line "scored {time}" uses the RFQ's `scoredAt`, now the input's `scoredAt`.
- `CHOICE_REASONS` is removed from `src/lib/rules.ts`. `VendorChoice` (9.3) loses `reason` and
  `reasonOther`: `requestId, optionId, chosenBy, chosenAt`. Business rule 8 ("Choosing a vendor needs a
  reason") is removed from the main spec. The reason is not kept anywhere: it is not on the PO, and the
  PO and Summary agents do not use it.

### 5.3 Processing

`POST /api/requests/{srId}/choice`, body `{ optionId }` (`reason` and `reasonOther` removed; ignored if
sent). `confirmVendor(user, srId, optionId)`:

1. validates the status and that the option exists on the RFQ (422 `"Choose one quoted option"`, as
   today) and checks the task (5.1);
2. **calls the Opus callback first** (section 6), so nothing changes unless Opus accepts;
3. on Opus 200, in one transaction:
   - `choice:{requestId}`: `requestId`, `optionId`, `chosenBy`, `chosenAt`;
   - SR: `status = PO_DRAFTING`, `openTaskId = ""`, `openTaskType = ""`, `updatedAt = now`;
     delete `opustask:{requestId}`;
   - activity `Vendor chosen · {vendorName}` (actor = the user), comment `{optionLabel or model}`
     (was `Reason: …`). It carries no price, so requesters may still see it;
4. returns `{ requestId, status }`.

Callback errors map to the same responses as spec 02, section 5.3, with a new `what` value:
`callbackApiError(e, srId, "vendor choice")`. 409 when Opus no longer waits, 500 when the output is not
declared, 502 otherwise. Nothing is written when the callback fails; IT Procurement can try again.

Call **F** (`callOpus("F", …)` with the flat payload) is removed.

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_knuuy8ufm": "{\"requestId\":\"SR-1051\",\"rfqId\":\"RFQ-1051-1\",\"scoredAt\":\"2026-12-18T10:00:00+08:00\",\"selectedOption\":{\"optionId\":\"OPT-1051-1\",\"rfqId\":\"RFQ-1051-1\",\"vendorId\":\"V-100234\",\"vendorName\":\"Northwind Tech Supplies\", … ,\"flags\":\"\"}}"
  },
  "status": "success"
}
```

**"Response JSON" content** (see the output sample): the **input JSON exactly as received**, every key
and value unchanged, except:

| Key | Change |
|---|---|
| `options` | Removed |
| `selectedOption` | Appended: the chosen option object **exactly as received** in the dispatch's `options` (found by `optionId`), not rebuilt from the portal's stored copy, so Opus gets back its own values and any keys the portal does not store |

- If a received key is named `selectedOption`, the portal's value wins.
- No choice reason, `chosenBy` or `chosenAt` in the Response JSON (open question 1, answered: not
  needed; the PO and Summary agents do not use them).
- **Not flat:** `selectedOption` is an object, an agreed exception to section 10.1 (like the vendors
  array of spec 05). It is inside a string output, so `flatten()` is not used for this call.
- The value is a string (`JSON.stringify`), as the output is `json_string`. Values in `output_data`
  are bare.
- New function `completeVendorChoice(task, optionId)` in `src/lib/opus/tasks.ts`, built like
  `completeVendorSelection`. It returns the Response JSON. It throws a plain `Error` if the option is not
  in the stored input (cannot happen after 3.4 and 5.3, as both read the same options).
- Outbound log: call **F**, name "Complete task VENDOR_CHOICE", `path` = `POST` + the callback URL path
  (`sim://callback/{execution_id}` in simulated mode), no token.

## 7. Simulated-Opus mode and seed

- When the RFQ closes in simulated mode (call E, the last vendor reply, or **Score now** on a `SCORING`
  SR), the simulator still emits `RFQ_CLOSED` when it closes the RFQ, but no longer emits
  `QUOTE_OPTION_SCORED` or `TASK_CREATED (VENDOR_CHOICE)`. After those events are applied, a new
  `simulateScoringTaskDispatch(requestId)` in `tasks.ts` builds the input JSON
  `{ requestId, rfqId, scoredAt, options }` from `scoreQuotes(…)` (the simulated Assess Vendor
  Quotations, same values as today) and sends a `SCORES_READY` dispatch through `handleTaskDispatch`.
- `POST /api/demo/simulate` (action `advance`) on a `SCORING` SR calls `simulateScoringTaskDispatch`,
  as it does for `AI_REVIEW` and `RFQ_DRAFTING`. Vendor replies that complete the RFQ do the same after
  their events.
- On Confirm vendor, the callback is logged, not sent (`result: "Simulated Opus: task completed"`). Then
  the simulator runs the simulated Create Purchase Order as call F does today: `PO_DRAFTED` and
  `TASK_CREATED (PO_FIRST_REVIEW)` through `handleOpusEvent` (`simulateAfterVendorChoice(requestId)`).
- `TASK_CREATED (VENDOR_CHOICE)` and `QUOTE_OPTION_SCORED` sent to `/api/opus/events` are rejected with
  409, `"Quotation scores arrive with the vendor-choice off-platform task: send it to POST /api/opus/tasks?taskType=SCORES_READY"`.
- Seed: the five seeded vendor choices (every SR past `SCORES_READY`) drop `reason` and `reasonOther`;
  their "Vendor chosen" activity comments (`Reason: …` today) become the option label or model.
- Seed: SR-1037 (Scores ready) gets an `opustask:SR-1037` record (`taskType` `VENDOR_CHOICE`, its
  `revisionRound`, `sim://` callback). Its `srInput` is `{ requestId, rfqId, scoredAt, options }` built
  from its seeded options. SR-1045 (Scoring) stays as is, so **Score now** shows the dispatch after a
  reset. Update the README's seed note.

## 8. Tests (manual)

```bash
# Dispatch (live-mode shape; use an SR in SCORING with no open task, its current rfqId, and its opusCaseId)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=SCORES_READY' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-vc","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_dt0nprme7":{"type":"json_string","display_name":"List of Shortlisted Vendors with Score","variable_name":"workflow_input_dt0nprme7",
           "value":"{\"requestId\":\"SR-1045\",\"rfqId\":\"RFQ-1045-1\",\"scoredAt\":\"2026-12-18T10:00:00+08:00\",\"options\":[{\"optionId\":\"OPT-1045-1\",\"rfqId\":\"RFQ-1045-1\",\"vendorId\":\"V-100234\",\"vendorName\":\"Northwind Tech Supplies\",\"optionNumber\":1,\"optionLabel\":\"\",\"model\":\"Dock X\",\"specification\":\"USB-C, 100 W\",\"unitPrice\":520,\"currency\":\"MYR\",\"vsPlaceholderPercent\":-5,\"leadTimeDays\":5,\"warrantyYears\":3,\"validUntil\":\"2027-01-15\",\"stock\":10,\"quotationRef\":\"Q-1\",\"attachmentName\":\"Q-1.pdf\",\"score\":90,\"scorePrice\":95,\"scoreLeadTime\":90,\"scoreSpecFit\":85,\"scoreWarranty\":100,\"scoreVendorPriority\":100,\"scoreTerms\":100,\"flags\":\"\"}]}"},
         "workflow_input_8k70zq1v0":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_8k70zq1v0","value":"<opusCaseId of SR-1045>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-vc","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_knuuy8ufm":{"type":"json_string","display_name":"Details of Chosen Vendors with Quotation","variable_name":"workflow_output_knuuy8ufm","is_nullable":true}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | Close RFQ now on P3 (simulated) | SR `SCORING` → `SCORES_READY`; options stored; task stored; activities "Quotations scored · N options" (internal), "Sent to IT Procurement to choose the vendor" |
| 2 | **Score now** on SR-1045 after a reset | Same as 1 |
| 3 | Dispatch for an SR in `WAITING_FOR_QUOTES` | 200; RFQ closed (`closedAt`, reason); activity "RFQ closed · …"; SR `SCORES_READY` |
| 4 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 5 | Dispatch for an SR in another status, or `rfqId` not the SR's RFQ | 409; nothing stored |
| 6 | `options` empty, duplicate `optionId`, option for another RFQ or a vendor not on the RFQ | 422; nothing stored |
| 7 | Dispatch while another task is open, or Case ID differs | 409 |
| 8 | Output `workflow_output_knuuy8ufm` not declared | 422 |
| 9 | `flags` sent as an array of `{ label }` objects | Stored as `"label1, label2"`; P4 shows the flag chips |
| 10 | P4 after the dispatch | Options sorted by vendor name; scores, breakdown and flags as in the input; "scored" time = `scoredAt` |
| 11 | Pick an option, Confirm vendor | Response JSON = input JSON without `options`, + `selectedOption` = that option exactly as received, no reason keys; SR `PO_DRAFTING`; `choice:` written without reason; `opustask:` deleted; activity "Vendor chosen · …" with the option label or model |
| 12 | Simulated: after 11 | PO drafted; SR `PO_FIRST_REVIEW`; P5 opens |
| 13 | P4 "Your choice" panel | No reason chips or Other field; Confirm vendor enabled once an option is picked; after the choice, "Chosen by …" with no reason. POST `/choice` with no `optionId` returns 422 |
| 14 | Callback returns 401 / 5xx | P4 shows the error; SR stays `SCORES_READY`; no choice written; outbound log shows the attempt without the token |
| 15 | `SCORES_READY` SR with no open task | P4 read-only with the info note; POST `/choice` returns 409 |
| 16 | `TASK_CREATED (VENDOR_CHOICE)` or `QUOTE_OPTION_SCORED` to `/api/opus/events` | 409 |
| 17 | Requester or HOD posts to `/choice` | 401 |
| 18 | Requester views the SR in `SCORES_READY` | "With IT Procurement"; no prices, scores or the internal "Quotations scored" entry |
| 19 | After a reset, open SR-1037 as Priya Nair | P4 shows the seeded options; Confirm vendor works end to end |
| 20 | Specs 02–05 tests | Unchanged |
| 21 | `npm run typecheck` | Passes |

## 9. Open questions

Answered 2026-12-17:

1. **Choice reason:** not needed. Not in the Response JSON (6), and removed from P4 and the vendor
   choice record (5.2). The reason does not appear on the PO.
2. **No options:** the option list can never be empty; Opus ensures it (section 10, item 5). The
   portal's 422 stays as a guard (3.4).
3. **Close reason:** Opus does not send one. When the dispatch closes a still-open RFQ, the portal
   works it out from the RFQ vendors (3.4).

No questions are open.

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-17 19:42 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 693). Relevant path:

```
Select Vendors For RFQ ─▶ Email RFQ to Vendor Status ─▶ Quotation Received List ─▶ Assess Vendor Quotations
   ─▶ Select Vendor for Purchase Order ─▶ Create Purchase Order ─▶ Approve Purchase Order ─▶ …
```

| Item | In the workflow | Spec |
|---|---|---|
| Scoring node | Agent "Assess Vendor Quotations" `b643eed9-dfe8-421d-9248-e2e73f5c5c7c`. Inputs: "List of Quotations" `workflow_input_7plvc5vm7` ← "Quotation Received List" `workflow_output_sbd6e7gsc`; "Hardcoded Input" `workflow_input_24yixar22` (default: a nested SR-1051 work-queue payload). Outputs: "List of Assessed Quotations" `workflow_output_qqnf2b4km` (`json_string`), "Hardcoded Output" `workflow_output_st4uqys6c` | Section 3.3 |
| Choice node | "Select Vendor for Purchase Order" `4001366e-6787-4723-a166-d3e0c52bef0f`, handler `human_task`, off-platform | Section 3 |
| Webhook | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=SCORES_READY`, header `x-api-key`, default timeout | Section 3.1 |
| Inputs | `workflow_input_dt0nprme7` "List of Shortlisted Vendors with Score" (`json_string`, nullable), **no source**; `workflow_input_8k70zq1v0` "Case ID" (`str`, not nullable) ← workflow input `workflow_input_jqbe3hpl4` | Section 3.2 |
| Output | `workflow_output_knuuy8ufm` "Details of Chosen Vendors with Quotation" (`json_string`, nullable), the only output, listed as the expected output | Section 6 |
| Next node | Agent "Create Purchase Order" `46f25315-4f46-4135-909e-203d2ae325d1`: input "Selected Vendor" `workflow_input_4nu8xg30z` ← `workflow_output_njpzmo2ew` of this node, **a key the node does not have**; "Hardcoded Input" `workflow_input_tdkxwpyd1` (SR-1051 default) | Outside this spec |

Changes needed **in Opus** before this works end to end (not portal work):

1. ~~Webhook~~ Done in v693: `?taskType=SCORES_READY`, header `x-api-key`.
2. **Still open: map the input.** `workflow_input_dt0nprme7` ← "Assess Vendor Quotations"
   `workflow_output_qqnf2b4km`. Consider making it not nullable.
3. ~~Add a Case ID input~~ Done in v693: `workflow_input_8k70zq1v0` ← `workflow_input_jqbe3hpl4`.
4. ~~Output type~~ Done in v693: `json_string`, the expected output.
5. **Still open: scoring output shape.** "Assess Vendor Quotations" must write `workflow_output_qqnf2b4km`
   in the input sample's shape (`requestId`, `rfqId`, `scoredAt`, flat `options` with the `score*` fields
   and `flags` as a comma-separated string), with **at least one option**: Opus must not reach "Select
   Vendor for Purchase Order" with an empty list. Its prompt and "Hardcoded Input" still use the nested
   work-queue shape (`quotations.options[].vendor`, `score.breakdown`, `flags[]` objects). The portal
   tolerates `flags` as objects (3.3) but not the nested vendor and score objects. Clear its "Hardcoded
   Input" default (SR-1051), still set in v693, so it cannot score SR-1051's sample quotes for another SR.
6. **Later steps (outside this spec).** Remap "Create Purchase Order" "Selected Vendor" to
   `workflow_output_knuuy8ufm` (the current source key does not exist) and clear its "Hardcoded Input"
   default.
