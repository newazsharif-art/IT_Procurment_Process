# 05 · Select vendors for RFQ (Opus off-platform task)

| | |
|---|---|
| Spec id | `05-spec-selectVendorsForRfq` |
| Status | Implemented |
| Date | 2026-12-17 |
| Follows | `specs/02-spec-approveServiceRequestR1.md` (HOD approves in round 1) and `specs/04-spec-approveServiceRequestR2.md` (HOD approves in round 2) |
| Changes | Section 10.2 call **D** and the `TASK_CREATED (VENDOR_SELECTION)` event of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; status model (5.1); screen P2; business rules (8) |
| Code touched | `src/lib/opus/tasks.ts`, `src/lib/workflow.ts` (`hodDecision`, `sendRfq`), `src/lib/opus/events.ts`, `src/lib/opus/simulator.ts`, `src/lib/rules.ts`, `src/lib/types.ts`, `src/lib/views.ts`, `src/lib/opus/fields.ts`, `src/app/api/demo/simulate/route.ts`, `src/app/(app)/itp/requests/[srId]/{vendors,rfq,quotations}/page.tsx`, `src/components/screens/WorkQueue.tsx`, `RequestDetailView.tsx`, `src/components/screens/SelectVendors.tsx`, new `src/components/EmailDraftEditor.tsx`, new `src/lib/html.ts`, `src/app/api/requests/[srId]/rfq/route.ts`, `src/lib/seed/data.ts` |
| Samples | `samples/spec05/Select Vendors for RFQ - Input JSON.json` (SR JSON Opus sends), `samples/spec05/Select Vendors for RFQ - Output JSON.json` (Response JSON the portal returns) |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v639, read through the Opus MCP on 2026-12-17 17:25 MYT (section 10) |

## 1. Goal

After the HOD approves (round 1 or round 2), the Opus workflow runs the agent **"Email RFQ
Generator"**, which appends an HTML `emailDraft` to the SR JSON. It then reaches the off-platform task
**"Select Vendors For RFQ"**, and Opus calls the portal with that JSON. The portal then:

1. stores the task and its callback (same mechanism as specs 02 to 04);
2. moves the SR to **Select vendors** (`SELECT_VENDORS`);
3. shows IT Procurement the registered vendors for the item's category and the RFQ email Opus
   drafted (`emailDraft`), which IT Procurement can edit;
4. when IT Procurement sends the RFQ, completes the Opus task by calling its callback. "Response JSON"
   holds the SR JSON as received, with `emailDraft` set to the email as sent (edited or not), plus a
   `vendors` array of `{ vendorId, vendorName, vendorEmail }`;
5. once Opus accepts, creates the RFQ and moves the SR to **Waiting for quotes** (`WAITING_FOR_QUOTES`).

This replaces the `TASK_CREATED (VENDOR_SELECTION)` event and call D to the placeholder
`/tasks/{id}/complete` URL. The HOD's approval no longer sets `SELECT_VENDORS`. The SR waits in a new
status, `RFQ_DRAFTING`, until Opus dispatches this task (section 4).

## 2. Flow

```
HOD (H2) ── Approve (round 1 or 2) ─▶ callback 200 ─▶ SR: RFQ_DRAFTING   (changed: was SELECT_VENDORS)
Opus workflow: Route Path Checker (true) ─▶ Email RFQ Generator (adds emailDraft)
           ─▶ Off-platform task "Select Vendors For RFQ"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=SELECT_VENDORS   (section 3)
                        ▼
Portal  1. check API key, taskType, dispatch, Case ID, SR state, HOD approval
        2. store task + callback; SR → SELECT_VENDORS; activity "Sent to IT Procurement to select vendors"
        3. reply 200 within 15 s
                        │
IT Procurement (P2) ── tick vendors, set deadline, edit email, Send RFQ ─▶ POST /api/requests/{srId}/rfq   (section 5)
                        │ 4. POST callback.url { output_data: { workflow_output_4yrcn1ys3 }, status: "success" }   (section 6)
                        │ 5. on Opus 200: RFQ created, SR → WAITING_FOR_QUOTES
                        ▼
Opus workflow resumes ─▶ Email RFQ to Vendor Status (one email per vendor) ─▶ Quotation Received List ─▶ …
```

## 3. Inbound: Opus dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=SELECT_VENDORS
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

Same route, auth and acknowledgement rules as spec 02, section 3.1. New `taskType` value:

| `taskType` | Task | SR must be |
|---|---|---|
| `SELECT_VENDORS` | Vendor selection for the RFQ ("Select Vendors For RFQ") | `RFQ_DRAFTING`, no open task |

The webhook URL is already set in Opus (section 10).

### 3.2 Inputs and output

| | Key | Type | Display name | Content |
|---|---|---|---|---|
| Input | `workflow_input_701sr6g1c` | `json_string` | Input JSON | The "Email RFQ Generator" output (`workflow_output_sjvmf42dw`): the approving round's Response JSON with `emailDraft` (and `category`) appended. See the input sample |
| Input | `workflow_input_hlzx9efo2` | `str` | Case ID | The Opus case id (workflow input `workflow_input_jqbe3hpl4`) |
| Output | `workflow_output_4yrcn1ys3` | `json_string` | Response JSON | Filled by the portal when the RFQ is sent (section 6). Not nullable |

Add to the `TASKS` table in `src/lib/opus/tasks.ts`:

```ts
// spec 05: "Select Vendors For RFQ"
SELECT_VENDORS: {
  node: "Select Vendors For RFQ", srInput: "workflow_input_701sr6g1c",
  caseInput: "workflow_input_hlzx9efo2", output: "workflow_output_4yrcn1ys3", taskType: "VENDOR_SELECTION", revisionRound: -1,
},
```

- `revisionRound: -1` means "any round": the vendor task runs after either HOD round. The stored task
  takes the SR's `revisionRound`. `taskConfigFor(task)` returns `TASKS.SELECT_VENDORS` for task type
  `VENDOR_SELECTION` before it looks at the round.
- `workflow_output_4yrcn1ys3` is the node's only output and its expected output. The portal checks
  that the dispatch declares it.

### 3.3 Fields the portal reads from the SR JSON

| Key | Use |
|---|---|
| `requestId` | Finds the SR |
| `revisionRound` | Must equal the SR's `revisionRound` |
| `hodReviewStatus` (round 0) or `hodReviewStatusR2` (round 1) | Must be `true`: the approving round's decision |
| `emailDraft` | The RFQ email, HTML. Stored on the task; the starting text of the editable draft on P2 (section 5.2). May be empty or missing |
| `emailError` | Optional. Set by the Email RFQ Generator when it could not draft the email. Only used in the activity entry (3.4) |
| `category` | Optional. If present and it differs from the portal's category for the hardware type, the portal logs a warning and uses its own (the vendor list is the portal's, 9.4) |

Every other key is kept as received and returned unchanged in the output (section 6).

### 3.4 Validation and status change

Same order and responses as spec 02, section 3.4, with these differences:

| Check | Response |
|---|---|
| `expected_output_schema` declares `workflow_output_4yrcn1ys3` | 422 |
| SR `status` is `RFQ_DRAFTING` and SR JSON `revisionRound` equals the SR's | 409 `"{requestId} is not waiting for vendor selection"` |
| The approving round's key (3.3) is `true` (boolean or `"true"`) | 409 `"{requestId} was not approved by the HOD"` |
| An open task already exists for the SR with another `execution_id` | 409 `"{requestId} already has an open Opus task"` |

Duplicate dispatches (same `execution_id`) return 200 `duplicate: true`, as in spec 02.

A missing or empty `emailDraft` does not block the dispatch, with or without `emailError`: IT Procurement
writes the email on P2 while selecting vendors, starting from the portal's standard draft (section 5.2).

On success, in **one transaction**:

- SR: `status = SELECT_VENDORS`, `openTaskId = execution_id`, `openTaskType = VENDOR_SELECTION`,
  `taskCreatedAt = now`, `updatedAt = now`. `revisionRound` does not change.
- Task record `opustask:{requestId}` (spec 02, 3.5) with `taskType` `VENDOR_SELECTION`,
  `revisionRound` = the SR's, `srInput` = the JSON as received (it holds `emailDraft`).
- Activity: `RFQ email drafted` (actor `AI agent`, `AI_AGENT`, internal), comment `""`; or, when the
  draft is empty, `RFQ email not drafted`, comment = `emailError` (or `""`).
- Activity: `Sent to IT Procurement to select vendors` (actor `Opus`, `OPUS`), comment `""`.

The draft is not copied onto the SR: the SR is sent to the browser on several screens, and only P2
needs the draft. P2's page reads it from the task record server-side (section 5.2).

## 4. Status and labels

New status `RFQ_DRAFTING`, between the HOD's approval and the vendor task. It works like `PO_DRAFTING`.

| Code | Meaning | Requester label | Staff (HOD, IT Procurement) label | Owner of next step |
|---|---|---|---|---|
| `RFQ_DRAFTING` | HOD approved; Opus drafting the RFQ email | With IT Procurement | Drafting RFQ email | Opus |
| `SELECT_VENDORS` | RFQ email drafted; IT Procurement to choose vendors | With IT Procurement (unchanged) | Select vendors (unchanged) | IT Procurement |
| `WAITING_FOR_QUOTES` | RFQ sent | Waiting for quotes (unchanged) | Waiting for quotes (unchanged) | Opus and vendors |

- `src/lib/types.ts`: add `RFQ_DRAFTING` to the status union, after `RETURNED`.
- `src/lib/rules.ts`: labels as above; chip tone "tertiary" (as `PO_DRAFTING`). Add `RFQ_DRAFTING` to
  `OPEN_STATUSES` and `ITP_STATUSES`, before `SELECT_VENDORS`.
- `src/lib/views.ts`: `RFQ_DRAFTING` joins the requester's "With IT Procurement" group and the
  IT Procurement **RFQs** list and work queue (stage "Approved by {hodName} · Opus drafting the RFQ
  email", action **View** → P2), with requester next step "Opus · drafting the RFQ email". It is not in
  the dashboard's "to do" list or the Select vendors count, as Opus owns it. It counts in the Work queue
  badge, as `PO_DRAFTING` does. In simulated mode the queue row has a **Draft RFQ now** button.
- `RequestDetailView.tsx` progress step: `RFQ_DRAFTING: 2`, as `SELECT_VENDORS`.
- Code names, and what they map to: "Select Vendors" = `SELECT_VENDORS`; "Drafting RFQ" = `RFQ_DRAFTING`.

## 5. Vendor selection (screen P2)

### 5.1 Who can act

- Only the **IT Procurement** role (unchanged: `apiUser("itp")`). Requester and HOD get 401.
- Only while `status = SELECT_VENDORS` and `opustask:{requestId}` exists with `taskType`
  `VENDOR_SELECTION`. Otherwise 409 `"{requestId} is not waiting for vendor selection"`.

### 5.2 P2 changes

- The page (`vendors/page.tsx`) reads `opustask:{requestId}` and passes the screen only
  `taskOpen` (boolean), `opusDraftHtml` (Opus's `emailDraft`, sanitised, below) and `standardDraftHtml`
  (the portal's standard draft). Never the task record, the callback URL or the token.
- `RFQ_DRAFTING` opens P2 too (no redirect). It shows the request summary and vendor list read-only,
  an info note "Opus is drafting the RFQ email. Refresh in a moment." and no editor or Send button. The
  same note shows for `SELECT_VENDORS` with no open task. In simulated mode a "Simulated Opus" bar
  offers **Run Email RFQ Generator** (`POST /api/demo/simulate`, action `advance`).
- **RFQ email panel** (replaces today's fixed preview; the portal no longer builds the subject and body
  in the screen):
  - "To: N vendors, one email each" stays above the editor.
  - **Editable draft.** A rich-text editor, label "Email draft" (the card is titled "RFQ email"), filled
    with Opus's `emailDraft` (also rendered on the server, so it shows before hydration). The
    subject is the draft's first line (`Subject: …`, see the sample) and is edited in place like the
    rest. New component `src/components/EmailDraftEditor.tsx`: a `contentEditable` area styled as an
    outlined M3 text field (min height ~280 px, scrolls when longer), with a small toolbar of icon
    buttons: **Bold**, **Italic**, **Underline**, **Bulleted list**, **Numbered list** (each with an
    `aria-label` and tooltip), and a text button **Reset to Opus draft** (**Reset to standard draft** when
    Opus sent none), shown once the text has changed. Pasted content is inserted as plain text. No new
    dependency.
  - Under the editor: helper text "Sent to each vendor as written. Prices, budgets and internal comments
    must not be added." and, once edited, a chip "Edited".
  - **No Opus draft** (`emailDraft` empty or missing): the editor starts with the portal's standard
    draft, with an info note "Opus didn't draft this email. A standard RFQ email is filled in; edit it
    as needed." The standard draft is the same HTML template as the sample, built by
    `rfqEmailHtml(sr)` in `workflow.ts` from `requestId`, `quantity`, `hardwareType`, `deliveryAddress`
    and `neededBy` (values HTML-escaped). `emailError` is not shown on P2.
  - **Sanitising:** the draft comes from an AI agent and then from the browser, so it is sanitised
    twice: by the page before it reaches the editor, and by `sendRfq` before it is sent and stored. Both
    use `sanitizeEmailHtml` in a new `src/lib/html.ts`. Allowed tags: `p`, `br`, `strong`, `b`, `em`,
    `i`, `u`, `ul`, `ol`, `li`, `div` (turned into `p`), with no attributes. Every other tag is removed
    and its text kept; `script`, `style`, `iframe` and similar are removed with their content. A list
    the editor left inside a paragraph (`<p><ul>…</ul></p>`) is unwrapped, and empty paragraphs are
    dropped. No new dependency.
  - **Quote deadline** and the reminder line stay as today, above the editor. The deadline is stored on
    the RFQ record for P3 and the simulated reminders. It is not in the draft and not in the output
    (open question 1, answered: not needed for the demo).
- **Send RFQ to N vendors** is disabled while the draft has no text. Vendor table, defaults (first
  three ticked) and the registered-vendors note are unchanged.
- Layout: two equal columns (`minmax(0, 1fr)` each) so the editor has room; one column on small
  screens and while there is no open task. The right column is no longer sticky, as the editor can be
  taller than the window.

### 5.3 Processing

`POST /api/requests/{srId}/rfq`, body `{ vendorIds, quoteDeadline, emailDraft }` (`emailDraft` is new: the
HTML from the editor). `sendRfq`:

1. validates as today (status, registered vendors for the category, at least one vendor, future
   deadline) and checks the task (5.1); sanitises `emailDraft` (5.2) and rejects it with 422
   `"Write the RFQ email"` (field `emailDraft`) when it has no text, or `"The RFQ email is too long"`
   when the sanitised HTML is over 20,000 characters;
2. **calls the Opus callback first** (section 6), so nothing changes unless Opus accepts;
3. on Opus 200, in one transaction:
   - RFQ record `rfq:{rfqId}` as today, with `sentAt = now`, `emailSubject` = the text of the draft's
     subject line (first paragraph starting `Subject:`, prefix removed; the portal's standard subject if
     none is found), `emailBody` = the sanitised draft HTML as sent;
   - RFQ vendor records, `WAITING`, as today;
   - SR: `status = WAITING_FOR_QUOTES`, `openTaskId = ""`, `openTaskType = ""`, `updatedAt = now`;
     delete `opustask:{requestId}`;
   - activity `Vendors selected` (actor = the user), comment
     `N registered vendor(s) · quote deadline {deadline}`, plus ` · email edited` when the sent draft
     differs from Opus's `emailDraft`;
4. returns `{ requestId, rfqId, status }`.

The portal sets `WAITING_FOR_QUOTES` on callback 200. A later `RFQ_SENT` event from Opus is still
accepted: it stamps `sentAt` again and adds "RFQ emailed to N vendors" (no status change).

Callback errors map to the same responses as spec 02, section 5.3, with a new `what` value:
`callbackApiError(e, srId, "vendor selection")`. 409 when Opus no longer waits, 500 when the output is
not declared, 502 otherwise. Nothing is written when the callback fails; IT Procurement can try again.

Call **D** (`callOpus("D", …)` with the flat payload) is removed.

## 6. Outbound: complete the Opus task (callback)

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_4yrcn1ys3": "{\"requestId\":\"SR-1051\", … ,\"emailDraft\":\"<p><strong>Subject: [SR-1051] RFQ – 27-inch monitor × 5</strong></p>…\",\"category\":\"Monitors\",\"vendors\":[{\"vendorId\":\"V-100234\",\"vendorName\":\"Northwind Tech Supplies\",\"vendorEmail\":\"sales@northwind.example\"},{\"vendorId\":\"V-100311\",\"vendorName\":\"Meridian Computer Sdn Bhd\",\"vendorEmail\":\"quotes@meridian.example\"}]}"
  },
  "status": "success"
}
```

**"Response JSON" content:** the **SR JSON exactly as received** in the dispatch (every key and
value unchanged), with `emailDraft` set to the email IT Procurement sent and one key appended (see
the output sample):

| Key | Type | Value |
|---|---|---|
| `vendors` | array of objects | One object per ticked vendor, in priority order: `vendorId` (SAP vendor number), `vendorName`, `vendorEmail`, from `ref:vendors`. At least one |

- `emailDraft` = the sanitised HTML from the editor (5.3), whether or not it was edited, so Opus sends
  exactly what IT Procurement saw. It keeps its position in the JSON; if Opus sent none, it is added
  before `vendors`. `emailError` is kept as received.
- If a received key is named `vendors`, the portal's value wins.
- **Not flat:** `vendors` is an array of objects, an agreed exception to section 10.1 (like the Case
  API body). It is inside a `json_string`, so `flatten()` is not used for this call.
- The value is a string (`JSON.stringify`), as the output is `json_string`. Values in `output_data`
  are bare.
- New function `completeVendorSelection(task, vendors, emailDraft)` in `src/lib/opus/tasks.ts`, built
  like `completeHodReview`. It returns the Response JSON.
- Outbound log: call **D**, name "Complete task VENDOR_SELECTION", `path` = `POST` + the callback URL
  path (`sim://callback/{execution_id}` in simulated mode), no token.

## 7. Simulated-Opus mode and seed

- On the HOD's approval (either round), `simulateAfterHodReview` sends a `SELECT_VENDORS` dispatch
  through the same handler, instead of `TASK_CREATED (VENDOR_SELECTION)`. Its SR input is the HOD's
  Response JSON with `emailDraft` = `rfqEmailHtml(sr)` and `category` from the hardware catalogue
  (the simulated Email RFQ Generator). Simulator call B with APPROVE no longer emits an event.
- On Send RFQ, the callback is logged, not sent (`result: "Simulated Opus: task completed"`). Then the
  simulator emits `RFQ_SENT` (as call D does today) through `handleOpusEvent`.
- `TASK_CREATED (VENDOR_SELECTION)` sent to `/api/opus/events` is rejected with 409,
  `"Vendor selection is an off-platform task: send it to POST /api/opus/tasks?taskType=SELECT_VENDORS"`.
- The `DISPATCH_TASK_TYPES` list gains `SELECT_VENDORS`.
- Seed: SR-1047 (Select vendors) gets an `opustask:SR-1047` record (`taskType` `VENDOR_SELECTION`,
  its `revisionRound`, `sim://` callback). Its `srInput` is the SR JSON as the approving round would
  send it (call A fields, AI fields, `hodReviewStatus: true`, `commentToRequestorR1`) plus `emailDraft`
  and `category`. Add one SR in `RFQ_DRAFTING` (HOD approved, no task yet) so the waiting state shows
  after a reset. Update the README's seed table.

## 8. Tests (manual)

```bash
# Dispatch (live-mode shape; use an SR in RFQ_DRAFTING with no open task, and its opusCaseId)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=SELECT_VENDORS' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-sv","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_701sr6g1c":{"type":"json_string","display_name":"Input JSON","variable_name":"workflow_input_701sr6g1c",
           "value":"{\"requestId\":\"SR-1051\",\"revisionRound\":0,\"hodReviewStatus\":true,\"commentToRequestorR1\":\"\",\"emailDraft\":\"<p><strong>Subject: [SR-1051] RFQ – 27-inch monitor × 5</strong></p><p>Dear vendor,</p>\",\"category\":\"Monitors\"}"},
         "workflow_input_hlzx9efo2":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_hlzx9efo2","value":"<opusCaseId of SR-1051>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-sv","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_4yrcn1ys3":{"type":"json_string","display_name":"Response JSON","variable_name":"workflow_output_4yrcn1ys3","is_nullable":false}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | HOD approves (round 1 or 2, simulated) | SR `RFQ_DRAFTING` → `SELECT_VENDORS`; task stored; activities "RFQ email drafted" (internal), "Sent to IT Procurement to select vendors" |
| 2 | HOD approves (live) before Opus dispatches | SR `RFQ_DRAFTING`, label "Drafting RFQ email"; P2 shows the info note, no Send button |
| 3 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 4 | Dispatch for an SR not in `RFQ_DRAFTING`, or `revisionRound` mismatch | 409; nothing stored |
| 5 | Dispatch with the approving round's key `false` | 409 |
| 6 | Dispatch with no `emailDraft` (with or without `emailError`) | 200; P2 editor starts with the portal's standard draft and the info note; activity "RFQ email not drafted" |
| 7 | Edit the draft (bold, list, text), then **Reset to Opus draft** | Editor returns to Opus's draft; "Edited" chip goes |
| 8 | Dispatch while another task is open, or Case ID differs | 409 |
| 9 | Output `workflow_output_4yrcn1ys3` not declared | 422 |
| 10 | `emailDraft` with `<script>`, `<img onerror>`, `<a href>`, or the same posted to `/rfq` | Text only; no script runs; tags removed before display and before sending |
| 11 | P2 editor | Starts with `emailDraft` as formatted HTML (subject line bold, bullet list); toolbar works; pasted text loses its formatting |
| 12 | Requester or HOD posts to `/rfq` | 401 |
| 13 | Edit the subject and body, send RFQ to 2 vendors | Response JSON = received JSON with `emailDraft` = the edited HTML, + `vendors` (2 objects, priority order); SR `WAITING_FOR_QUOTES`; RFQ `emailSubject` = the edited subject; activity ends "· email edited"; `opustask:` deleted |
| 13a | Send RFQ with the draft cleared | Send disabled; API returns 422 "Write the RFQ email" |
| 14 | Callback returns 401 / 5xx | P2 shows the error; SR stays `SELECT_VENDORS`; no RFQ written; outbound log shows the attempt without the token |
| 15 | `TASK_CREATED (VENDOR_SELECTION)` to `/api/opus/events` | 409 |
| 16 | Requester views the SR in `RFQ_DRAFTING` / `SELECT_VENDORS` | "With IT Procurement"; no draft, no vendor list |
| 17 | After a reset, open SR-1047 as Priya Nair | P2 shows the seeded draft; Send RFQ works end to end; P3 opens |
| 18 | Specs 02–04 tests | Unchanged, except that HOD approval now leads to `RFQ_DRAFTING` |
| 19 | `npm run typecheck` | Passes |

## 9. Open questions

Answered 2026-12-17:

1. **Quote deadline:** not needed for the demo. It stays in the portal (RFQ record, P3, simulated
   reminders); it is not sent to Opus and not added to the email (5.2).
2. **Editing the draft:** yes. P2 has a rich-text editor; the edited HTML replaces `emailDraft` in the
   output (5.2, 6).
3. **Draft error:** does not block anything. The dispatch is accepted with or without a draft, and IT
   Procurement writes the email on P2, starting from the portal's standard draft (3.4, 5.2).
4. **New status:** `RFQ_DRAFTING`, staff label "Drafting RFQ email", requester label "With IT
   Procurement" (4).

No questions are open.

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-17 17:25 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 639, active, `valid: false`). Relevant path:

```
Route Path Checker (round 1, true) ─┐
                                    ├─▶ Email RFQ Generator ─▶ Select Vendors For RFQ ─▶ Email RFQ to Vendor Status ─▶ Quotation Received List ─▶ …
Route Path Checker (round 2, true) ─┘
```

| Item | In the workflow | Spec |
|---|---|---|
| Draft node | Agent "Email RFQ Generator" `59440f1d-91a3-42b6-b34d-f8897b734329`. Inputs: "Round 1 Response" ← `workflow_output_smtuumcbw`, "Round 2 Response" ← `workflow_output_13g3m8h3q`, "Hardcoded Input" (default SR-1051 JSON, "Clear after development"). Output `workflow_output_sjvmf42dw` "Response JSON with Email Draft": the round-2 JSON if usable, else round 1, with `emailDraft` (single-line HTML) or an empty draft and `emailError` | Sections 3.3, 3.4 |
| Vendor node | "Select Vendors For RFQ" `9dd3cf04-bed3-446a-8be7-43d146f44e72`, handler `human_task`, off-platform | Section 3 |
| Webhook | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=SELECT_VENDORS`, header `x-api-key`, default timeout | Section 3.1 |
| Inputs | `workflow_input_701sr6g1c` "Input JSON" (`json_string`, not nullable) ← "Email RFQ Generator" `workflow_output_sjvmf42dw`; `workflow_input_hlzx9efo2` "Case ID" (`str`, not nullable) ← workflow input `workflow_input_jqbe3hpl4` | Section 3.2 |
| Output | `workflow_output_4yrcn1ys3` "Response JSON" (`json_string`, not nullable), the only output, listed as the expected output | Section 6 |
| Next node | Agent "Email RFQ to Vendor Status" `26e220e0-f0c8-49d2-b45a-165ab04b90b1`: no inputs, empty prompt, output `workflow_output_v7k983rdt` "Send Email Status" (`bool`) | Outside this spec |

Changes needed **in Opus** before this works end to end (not portal work):

1. ~~Make the node an off-platform task~~ Done in v639 (webhook, header, expected output as above).
2. ~~Map the input~~ Done in v639: `workflow_input_701sr6g1c` ← `workflow_output_sjvmf42dw`.
3. ~~Add a Case ID input~~ Done in v639: `workflow_input_hlzx9efo2` ← `workflow_input_jqbe3hpl4`.
4. ~~Remove "Hardcoded Output"~~ Done in v639. **Still open:** clear the "Email RFQ Generator"'s
   "Hardcoded Input" default (`workflow_input_p88636taq`, SR-1051 JSON), so a missing round response
   cannot draft an email for SR-1051 (the portal would reject that dispatch with 409, as SR-1051's state
   would not match).
5. **Later steps (outside this spec).** "Email RFQ to Vendor Status" has no inputs; it should read
   "Select Vendors For RFQ" `workflow_output_4yrcn1ys3` (`emailDraft` + `vendors`) and send one email
   per vendor.
