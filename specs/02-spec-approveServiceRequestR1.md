# 02 · HOD approval of a service request, round 1 (Opus off-platform task)

| | |
|---|---|
| Spec id | `02-spec-approveServiceRequestR1` |
| Status | Draft |
| Date | 2026-12-15 |
| Changes | Section 10.2 call **B** (round 1 only) and the round-1 `AI_REVIEW_COMPLETED` + `TASK_CREATED (HOD_SR_REVIEW)` events of section 10.3 in `IT-Procurement-Portal-Frontend-Spec.md`; screen H2; labels in section 5.1 |
| Follows | `specs/01-spec-newSR.md` (case started, SR in `AI_REVIEW`) |
| Code touched | new `src/app/api/opus/tasks/route.ts`, new `src/lib/opus/tasks.ts`, `src/lib/opus/client.ts`, `src/lib/workflow.ts` (`hodDecision`), `src/lib/opus/simulator.ts`, `src/lib/repo.ts`, `src/lib/types.ts`, `src/lib/rules.ts`, `src/lib/views.ts`, `src/components/screens/HodReview.tsx` |
| Opus reference | [Off-Platform Task](https://developer.opus.com/tasks/off-platform-task.md), [v2.8 release notes](https://developer.opus.com/release-notes/opus-v2-8) |
| Opus workflow | "IT Procurement Workflow" `61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery Pod", v291, read through the Opus MCP on 2026-12-15 23:04 MYT (section 10) |

## 1. Goal

After the Opus AI agent has checked a submitted SR, the Opus workflow reaches an **off-platform task**
for the HOD. Opus calls the portal with the SR and the AI result. The portal then:

1. stores the AI result (`aiReviewStatus`, `aiDecision`, `aiComment`) and the task's callback;
2. moves the SR to **Waiting for HOD approval · Round 1**;
3. lets **only the SR's HOD** approve it, or return it to the requester with a comment;
4. completes the Opus task by calling the task's callback. "Response JSON" (`workflow_output_smtuumcbw`) holds the whole SR JSON
   that Opus sent, plus `hodReviewStatus` (the decision) and `commentToRequestorR1`;
5. moves the SR to **Select vendors** (approved) or **Returned to requester · Round 1** (returned).

For round 1 this replaces the current flow: the `AI_REVIEW_COMPLETED` and
`TASK_CREATED (HOD_SR_REVIEW)` events, and call B to a placeholder `/tasks/{id}/complete` URL.
Round 2 (after the requester resubmits) is out of scope and keeps the current behaviour until a
later spec covers it.

## 2. Flow

```
Opus workflow (case from spec 01)
  AI agent review ─▶ Off-platform task "HOD approval R1"
                        │ dispatch: POST {portal}/api/opus/tasks?taskType=WITH_HOD_R1   (section 3)
                        ▼
Portal  1. check API key, find the SR in the inputs, validate
        2. store AI result + callback; SR: AI_REVIEW → WITH_HOD (round 1)
        3. reply 200 within 15 s
                        │
HOD (H2) ── Approve / Return + comment ─▶ POST /api/requests/{srId}/decision   (section 5)
                        │ 4. POST callback.url  { output_data: { workflow_output_smtuumcbw }, status: "success" }   (section 6)
                        │ 5. on Opus 200: SR → SELECT_VENDORS  or  RETURNED (round 1)
                        ▼
Opus workflow resumes; reads "Response JSON"
```

## 3. Inbound: Opus off-platform task dispatch

### 3.1 Endpoint

```http
POST /api/opus/tasks?taskType=WITH_HOD_R1
content-type: application/json
x-api-key: {OPUS_EVENTS_API_KEY}
```

- `/api/opus/tasks` is the route for every off-platform task. It is separate from
  `/api/opus/events`, because the body is Opus's dispatch envelope, not a flat portal event.
- **`taskType` query parameter (required)** says which task the dispatch is for, because Opus's
  dispatch body does not name the task or node. This spec defines one value:

  | `taskType` | Task | SR must be |
  |---|---|---|
  | `WITH_HOD_R1` | HOD approval, round 1 ("Approve Procurement Request Round 1") | `AI_REVIEW`, `revisionRound` 0 |

  Later specs add values (round 2, vendor selection, PO reviews). The SR state is still checked as a
  guard, so a stale or late dispatch cannot move an SR that is past that step.
- **Auth:** in Opus, set the webhook URL to
  `https://{portal host}/api/opus/tasks?taskType=WITH_HOD_R1` and add the webhook header
  `x-api-key: {OPUS_EVENTS_API_KEY}`.
  The portal checks it exactly as `/api/opus/events` does: constant-time compare,
  `Authorization: Bearer` also accepted, 401 if wrong, 503 in production if the key is not set.
- Vercel Deployment Protection must not block this route (same as `/api/opus/events`, main spec 3).

### 3.2 Body (Opus dispatch envelope)

Opus wraps the task inputs in its envelope. The sample request (section 3.3) is the **value of one
input**, not the whole body. The two inputs are those of the human node "Approve Procurement Request Round 1"
(section 10):

```json
{
  "execution_id": "7d1e…",
  "workflow_id": "61aa9914-c838-46ad-87ce-e499747e0e0d",
  "workflow_name": "IT Procurement Workflow",
  "inputs": {
    "workflow_input_iv334dzo7": {
      "type": "json_string",
      "display_name": "Output JSON",
      "variable_name": "workflow_input_iv334dzo7",
      "value": "{\"requestId\":\"SR-1042\", … section 3.3 …}"
    },
    "workflow_input_e1ljcv6up": {
      "type": "str",
      "display_name": "Case ID",
      "variable_name": "workflow_input_e1ljcv6up",
      "value": "0f6b2c1e-…"
    }
  },
  "callback": {
    "url": "https://operator.opus.com/v1/execution/callback/7d1e…",
    "token": "…",
    "token_header": "X-Opus-Callback-Token"
  },
  "expected_output_schema": {
    "workflow_output_smtuumcbw": { "type": "json_string", "display_name": "Response JSON", "variable_name": "workflow_output_smtuumcbw", "is_nullable": false }
  }
}
```

How the portal reads it:

| Need | Taken from | Rule |
|---|---|---|
| Opus task id | `execution_id` | Required. Stored as `openTaskId` |
| SR JSON | `inputs.workflow_input_iv334dzo7.value` (the AI review node's "Output JSON") | A JSON **string**: parsed with `JSON.parse` (after trimming code fences, which the agent may add). An object value is also accepted. Must contain `requestId`. The key is a constant in `src/lib/opus/tasks.ts`, next to `INPUT_SR_FIELDS` |
| Case ID | `inputs.workflow_input_e1ljcv6up.value` | Must equal the SR's `opusCaseId` (spec 01). Otherwise 409 `"Case ID does not match {requestId}"` |
| Callback | `callback.url`, `callback.token`, `callback.token_header` | All required. Kept server-side only (section 3.5) |
| Output name | `expected_output_schema` | Must declare "Response JSON" (`workflow_output_smtuumcbw`). Otherwise the dispatch is rejected with 422 (the task is set up wrong) |

### 3.3 SR JSON (input value)

As sent by Opus (sample):

```json
{
  "requestId": "SR-0000",
  "submittedAt": "YYYY-MM-DDThh:mm:ss+hh:mm",
  "status": "SUBMITTED",
  "revisionRound": 0,
  "requesterName": "<full name>",
  "requesterEmail": "<name>@<organisation domain>",
  "country": "<country>",
  "businessUnit": "<code>",
  "companyName": "<legal entity name>",
  "departmentName": "<department>",
  "costCentre": "<XX-0000>",
  "requestType": "Request new asset",
  "hardwareType": "Wireless mouse",
  "placeholderUnitPrice": 60,
  "currency": "<ISO 4217 code>",
  "quantity": 10,
  "estimatedTotal": 600,
  "requestedFor": "<six emails>",
  "description": "<item description and the requirements it must meet>",
  "deliveryAddress": "<site, floor, room or team>",
  "neededBy": "YYYY-MM-DD",
  "hodName": "<full name>",
  "hodEmail": "<name>@<organisation domain>",
  "justification": "<business reason>",
  "aiReviewStatus": true,
  "aiDecision": "RETURN",
  "aiComment": "Ten mice for a team of six? Please request one per person, or explain why you need the spares."
}
```

The SR fields are the call A fields (spec 01, section 4). Opus adds three AI fields:

| Field | Type | Meaning | Stored on SR as |
|---|---|---|---|
| `aiReviewStatus` | boolean (`true`/`"true"` accepted) | The AI review ran and produced a result | `aiReviewStatus` |
| `aiDecision` | `"PASSED"` \| `"RETURN"` | The AI agent's verdict (the agent's prompt allows only these two). `PASSED` = no blocking anomaly, may go to the HOD; `RETURN` = at least one blocking anomaly. Advisory: the HOD decides | `aiDecision` |
| `aiComment` | string | The AI agent's comment from the AI review | `aiComment` |

- **The portal's stored SR is the source of truth.** Only the three AI fields are stored from the
  dispatch. The other fields are not copied onto the SR; they are kept untouched only so they can be
  echoed back in "Response JSON" (`workflow_output_smtuumcbw`) (section 6).
- `aiDecision` is upper-cased. Any value other than `PASSED` / `RETURN` is stored as `""` and shown as "No suggestion".
- `aiComment` may be numbered in one string (`"1) … 2) …"`); `PASSED` with notes starts with `"Passed with notes:"`.
- `aiReviewStatus: false` is allowed (unreadable body). The HOD still reviews, and H2 shows "AI review did not complete".
- **A `RETURN` from the AI does not skip the HOD.** In the workflow the AI node goes straight to the HOD
  node; the HOD sees the AI verdict and decides.

### 3.4 Validation and status change

Checked in this order. Any failure writes nothing.

| Check | Response |
|---|---|
| API key | 401 |
| `taskType` query parameter present / known (`WITH_HOD_R1`) | 400 `"taskType query parameter is required"` / 422 `"Unknown taskType"` |
| Body is JSON with `execution_id`, a callback (`url`, `token`, `token_header`) and an SR input | 400 `"Not an Opus off-platform task dispatch"` |
| `expected_output_schema` declares "Response JSON" (`workflow_output_smtuumcbw`) | 422 |
| Live mode: `callback.url` is `https` and its host is the Opus host (the host of `OPUS_CASE_API_URL`, default `operator.opus.com`) | 422 `"Callback URL is not an Opus URL"` (stops the portal from POSTing the token elsewhere) |
| `requestId` exists | 404 |
| `execution_id` already stored for this SR | **200**, `duplicate: true`, nothing changes (Opus retries dispatches) |
| SR `status` is `AI_REVIEW` and `revisionRound` is `0` (SR input `revisionRound` is `0`) | 409 `"{requestId} is not waiting for HOD approval round 1"` |

On success, in **one transaction** (`writeSR(next, activities, extraOps)`):

- SR: `status = WITH_HOD`, `revisionRound = 0`, `openTaskId = execution_id`,
  `openTaskType = HOD_SR_REVIEW`, `taskCreatedAt = now`, `aiReviewStatus`, `aiDecision`,
  `aiComment`, `aiReviewedAt = now`, `updatedAt = now`.
- Task record `opustask:{requestId}` (section 3.5).
- Activity:
  1. `AI agent check complete` (actor `AI agent`, `AI_AGENT`), comment
     `Passed` / `Suggests return` / `Did not complete`, then ` · {aiComment}` when non-empty.
  2. `Sent to {hodName} for review` (actor `Opus`, `OPUS`), comment `Round 1 of 2`.

Reply within 15 s (Opus's default acknowledgement timeout):

```json
{ "ok": true, "requestId": "SR-1042", "status": "WITH_HOD", "duplicate": false }
```

Status codes for Opus: 2xx acknowledges. 4xx makes Opus fail the step at once (configuration or data
error). 5xx is retried by Opus up to 3 times.

### 3.5 Task record (new key)

```
opustask:{requestId}   JSON, no TTL, deleted when the task is completed
```

```json
{
  "requestId": "SR-1042",
  "executionId": "7d1e…",
  "taskType": "HOD_SR_REVIEW",
  "revisionRound": 0,
  "callbackUrl": "https://operator.opus.com/v1/execution/callback/7d1e…",
  "callbackToken": "…",
  "callbackTokenHeader": "X-Opus-Callback-Token",
  "srInput": "{…the SR JSON exactly as received, as a string…}",
  "receivedAt": "2026-12-15T09:31:02+08:00"
}
```

- Separate from `sr:{id}` on purpose: SR records are passed to client components (H2 receives the
  SR as props), so the callback token must never be on the SR.
- The token is never logged, never written to the outbound log and never returned by any API.
- Add `opustask:` to the key list in main spec 9.1. `npm run seed` / demo reset delete it with the
  other `ipp:` keys.

## 4. Status and labels

The status codes stay the same. The round is `revisionRound` (0 = round 1). Only the labels change,
and only for round 1:

| Code | `revisionRound` | Requester label | Staff (HOD, IT Procurement) label |
|---|---|---|---|
| `WITH_HOD` | 0 | Waiting for HOD approval · Round 1 | Waiting for HOD approval · Round 1 |
| `RETURNED` | 0 | Returned to requester · Round 1 | Returned to requester · Round 1 |
| `SELECT_VENDORS` | any | With IT Procurement (unchanged) | Select vendors (unchanged) |
| `WITH_HOD` | 1 | With HOD (unchanged, round 2) | With HOD (unchanged, round 2) |

- `statusLabel(status, role)` in `src/lib/rules.ts` takes the SR (or its `revisionRound`) so it can
  pick the round-1 label. Chip colours do not change.
- Code names asked for in the request, and what they map to:
  "Waiting For HOD Approval Round 1" = `WITH_HOD` + round 0;
  "ReturnToRequestorR1" = `RETURNED` + round 0; "Select Vendors" = `SELECT_VENDORS`.
- `RETURNED` is only reachable in round 1 (a round-2 return cancels the SR), so screen R4
  (revise and resubmit) keeps working unchanged.

## 5. HOD decision (screen H2)

### 5.1 Who can act

- Only the **HOD** role, and only the HOD named on the SR (`sr.hodEmail === user.email`). This is
  already enforced by `apiUser("hod")` on `POST /api/requests/{srId}/decision` and the check in
  `hodDecision`; requester and IT Procurement get 401, another HOD gets 404.
- Only while `status = WITH_HOD`, `revisionRound = 0` and `opustask:{requestId}` exists. Otherwise 409.
- H2 shows **Approve** and **Return to requester** only when the HOD can act. Other roles see the
  request read-only (unchanged).

### 5.2 H2 changes

- The AI card shows:
  - the AI verdict as a chip: **AI: Passed** (success tone) or **AI suggests: Return**
    (tertiary tone); "No suggestion" (neutral tone) when `aiDecision` is `""`;
  - `aiComment` as the AI agent's comment;
  - "AI review did not complete" when `aiReviewStatus` is `false`.
  The suggestion is advisory: the HOD may approve against a `RETURN` suggestion, and the reverse.
- The comment box is labelled **Comment to requester**.
  - Return: required (existing rule: 422 "A comment is required when returning a request").
  - Approve: optional.
- The HOD dashboard and approvals inbox use the `aiDecision` chip instead of `aiChip()`'s note count
  when `aiDecision` is set (`src/lib/views.ts`).

### 5.3 Request and processing

`POST /api/requests/{srId}/decision` (unchanged contract):

```json
{ "decision": "APPROVE" | "RETURN", "comment": "…" }
```

For a round-1 SR with an `opustask:` record, `hodDecision`:

1. validates as today (role, owner, status, decision, comment rule);
2. **calls the Opus callback first** (section 6), so the SR does not move unless Opus accepts the
   decision;
3. on Opus 200, in one transaction:
   - APPROVE: `status = SELECT_VENDORS`, `hodApprovedAt = now`; activity `Approved by {hodName}`,
     comment = the HOD's comment;
   - RETURN: `status = RETURNED`, `lastReturnComment = comment`, `lastReturnBy`, `lastReturnAt`;
     activity `Returned by {hodName}`, comment = the HOD's comment;
   - both: `openTaskId = ""`, `openTaskType = ""`, `updatedAt = now`; delete `opustask:{requestId}`;
4. returns `{ requestId, status }`.

If the callback fails, nothing is written, and the HOD sees the error and can try again:

| Opus callback response | Portal response to H2 |
|---|---|
| 200 | 200 `{ requestId, status }` |
| 401 (token wrong or already used, or the step is closed) | 409 `"Opus is no longer waiting for this decision. Refresh the page."` |
| 404 (unknown execution) | 409, same message |
| 422 (output not declared on the task) | 500 `"Opus task is not configured for this decision. Contact the administrator."` |
| other / network error / 15 s timeout | 502 `"We couldn't send your decision to Opus. Try again."` |

Every attempt is written to the outbound log (section 6.3).

## 6. Outbound: complete the Opus task (callback)

### 6.1 Request

```http
POST {callback.url}
content-type: application/json
{callback.token_header}: {callback.token}
```

```json
{
  "output_data": {
    "workflow_output_smtuumcbw": "{\"requestId\":\"SR-1042\", … ,\"aiComment\":\"Ten mice for a team of six? …\",\"hodReviewStatus\":false,\"commentToRequestorR1\":\"Please reduce to 6, one per person.\"}"
  },
  "status": "success"
}
```

- URL and header name come from the dispatch, never built by hand.
- "Response JSON" (`workflow_output_smtuumcbw`) is declared `json_string`: its value is a **string**: the JSON below, serialised
  with `JSON.stringify`.
- Values in `output_data` are bare. They are not wrapped as `{ value, type }` (Opus would store the
  wrapper as the value).
- No `type` field is sent (not needed since Opus v2.8).

### 6.2 "Response JSON" content

The **whole SR JSON exactly as received** in the dispatch (section 3.3, every key and value
unchanged, including `status`, `aiReviewStatus`, `aiDecision`, `aiComment`), with these keys added
at the end:

| Key | Type | Value |
|---|---|---|
| `hodReviewStatus` | boolean | `true` = approved, `false` = returned. **The workflow's "Route Path Checker" after the HOD node reads this key** (its prompt: "Read the hodReviewStatus from JSON"): `true` → "Select Vendors for RFQ", `false` → "Procurement Request Input Revision" |
| `commentToRequestorR1` | string | The HOD's comment to the requester. `""` when approving with no comment |

- Only these two keys are added (decided 2026-12-15): `hodReviewStatus` is enough for Opus to branch.
  Who decided and when stays in the portal's activity log.
- If a received key has the same name as an added key, the added value wins.
- The JSON stays flat (main spec 10.1).

Opus branches on `hodReviewStatus`.

### 6.3 Outbound log

Record each attempt as call **B** (`CALL_NAMES.B` = "Complete task HOD_SR_REVIEW (round 1)"):
`path: "POST /v1/execution/callback/{execution_id}"`, `payload` = the body of 6.1, and
`result` = `HTTP {status}` or the error. Never log the token or its header value.

## 7. Simulated-Opus mode

No Opus dispatch arrives when `OPUS_BASE_URL` is unset, so the simulator produces one:

- `simulateCaseStarted` (spec 01) no longer emits `AI_REVIEW_COMPLETED` + `TASK_CREATED (HOD_SR_REVIEW)`
  for round 1. It builds a dispatch envelope (`execution_id = sim-exec-{n}`,
  `callback.url = "sim://callback/{execution_id}"`, a random token, `expected_output_schema` with
  "Response JSON" (`workflow_output_smtuumcbw`)). The SR JSON is the call A fields plus generated `aiReviewStatus`, `aiDecision`
  (`PASSED` or `RETURN`) and `aiComment` (deterministic, from `generators.ts`), sent as a JSON
  string in `workflow_input_iv334dzo7`, with the case id in `workflow_input_e1ljcv6up`. It is passed to the **same** handler as
  `POST /api/opus/tasks` (`src/lib/opus/tasks.ts`).
- The `sim://` host check is skipped only in simulated mode.
- On the HOD decision, the callback is not sent. It is recorded in the outbound log as simulated with
  `result: "Simulated Opus: task completed"`, and then the simulator emits what the workflow would do
  next:
  - APPROVE → `TASK_CREATED (VENDOR_SELECTION)` (status already `SELECT_VENDORS`, no extra activity);
  - RETURN → the `RETURNED_R1` off-platform task dispatch (spec 03), with the HOD's Response JSON as input (status already `RETURNED`).
- Seed: SR-1046 (with the HOD, round 1) gets an `opustask:SR-1046` record and AI fields, so H2 works
  straight after a reset.

## 8. Tests (manual)

```bash
# 1. Dispatch (live-mode shape; use an SR in AI_REVIEW, and its opusCaseId as the Case ID)
curl -X POST 'http://localhost:3000/api/opus/tasks?taskType=WITH_HOD_R1' \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"execution_id":"exec-test-1","workflow_id":"61aa9914-c838-46ad-87ce-e499747e0e0d","workflow_name":"IT Procurement Workflow",
       "inputs":{
         "workflow_input_iv334dzo7":{"type":"json_string","display_name":"Output JSON","variable_name":"workflow_input_iv334dzo7",
           "value":"{\"requestId\":\"SR-1048\",\"revisionRound\":0,\"status\":\"SUBMITTED\",\"hardwareType\":\"Wireless mouse\",\"quantity\":10,\"aiReviewStatus\":true,\"aiDecision\":\"RETURN\",\"aiComment\":\"Ten mice for a team of six?\"}"},
         "workflow_input_e1ljcv6up":{"type":"str","display_name":"Case ID","variable_name":"workflow_input_e1ljcv6up","value":"<opusCaseId of SR-1048>"}},
       "callback":{"url":"https://operator.opus.com/v1/execution/callback/exec-test-1","token":"t","token_header":"X-Opus-Callback-Token"},
       "expected_output_schema":{"workflow_output_smtuumcbw":{"type":"json_string","display_name":"Response JSON","variable_name":"workflow_output_smtuumcbw","is_nullable":false}}}'
```

| # | Case | Expected |
|---|---|---|
| 1 | Valid dispatch, SR in `AI_REVIEW`, round 0 | 200; SR `WITH_HOD`, label "Waiting for HOD approval · Round 1"; two activity entries; H2 shows the AI chip and comment |
| 2 | Same dispatch again | 200 `duplicate: true`; nothing changes |
| 3 | Wrong or missing `x-api-key` | 401 |
| 3a | No `taskType` query parameter / unknown value | 400 / 422; nothing stored |
| 4 | SR not in `AI_REVIEW` | 409 |
| 5 | `callback.url` host not Opus (live) | 422; nothing stored |
| 5a | Case ID differs from the SR's `opusCaseId` | 409; nothing stored |
| 6 | Requester or IT Procurement posts a decision | 401 |
| 7 | HOD returns with no comment | 422; no callback sent |
| 8 | HOD approves | Callback "Response JSON" (`workflow_output_smtuumcbw`) = received JSON + `hodReviewStatus: true`, `commentToRequestorR1` (no other keys added); SR `SELECT_VENDORS`; `opustask:` deleted |
| 9 | HOD returns with comment | `hodReviewStatus: false`, `commentToRequestorR1` = the comment; SR `RETURNED`, label "Returned to requester · Round 1"; requester sees the comment on R3 and can revise (R4) |
| 10 | Callback returns 401 / 5xx | H2 shows the error; SR stays `WITH_HOD`; outbound log shows the attempt without the token |
| 11 | Simulated mode: submit a new SR | Ends in `WITH_HOD` round 1 with generated AI fields, through `/api/opus/tasks`'s handler |
| 12 | `npm run typecheck` | Passes |

## 9. Open questions

Answered 2026-12-15:

1. **Status codes:** no distinct codes. Keep `WITH_HOD` / `RETURNED` with round-1 labels (section 4).
2. **Spelling:** `commentToRequestorR1`.
3. **Keys in "Response JSON" (`workflow_output_smtuumcbw`):** only `hodReviewStatus` and `commentToRequestorR1` are added (6.2).
4. **Telling tasks apart:** the `taskType` query parameter on the webhook URL; `WITH_HOD_R1` for this
   task (3.1).
5. **Workflow id:** `61aa9914-c838-46ad-87ce-e499747e0e0d` ("IT Procurement Workflow"), set as
   `OPUS_SR_WORKFLOW_ID` (spec 01 updated).

6. **Per-task webhook URL:** Opus can pass a query string per off-platform task, so
   `?taskType=WITH_HOD_R1` is set on this task's webhook URL.
7. **Webhook header:** the off-platform webhook sends `x-api-key` as a header. Opus POSTs the dispatch.

No questions are open.

### 9.1 Opus configuration for this task

| Setting | Value |
|---|---|
| Webhook URL | `https://it-procurement-portal.vercel.app/api/opus/tasks?taskType=WITH_HOD_R1` (set in Opus, confirmed through the Opus MCP on 2026-12-15 23:57 MYT, v320, with header `x-api-key` and expected output `workflow_output_smtuumcbw`) |
| Method | `POST` |
| Header | `x-api-key: {OPUS_EVENTS_API_KEY}` (the same value as the portal's environment variable) |
| Acknowledgement timeout | 15 s (default) |

## 10. Checked against the Opus workflow (Opus MCP, 2026-12-15 23:04 MYT)

Workflow "IT Procurement Workflow" (`61aa9914-c838-46ad-87ce-e499747e0e0d`, workspace "Opus Delivery
Pod", version 303). Relevant path:

```
Input ─▶ Procurement Request AI Review (agent) ─▶ Approve Procurement Request Round 1 (off-platform task)
      ─▶ Route Path Checker (reads hodReviewStatus) ─┬ true  ─▶ Select Vendors for RFQ
                                                     └ false ─▶ Procurement Request Input Revision
                                                                 ─▶ Approve Procurement Request - Round 2 ─▶ …
```

Found, and used in this spec:

| Item | In the workflow | Spec |
|---|---|---|
| Workflow inputs | `workflow_input_d7vg9o0mh` "Procurement Request Body" (`json_string`), `workflow_input_jqbe3hpl4` "Case ID" (`str`) | Same keys as spec 01 |
| AI node output | `workflow_output_w60qj2cq1` "Output JSON" (`json_string`): the input body + `aiReviewStatus`, `aiDecision` (`PASSED`/`RETURN`), `aiComment` | Section 3.3 |
| HOD node inputs (renamed 2026-12-15, v291) | `workflow_input_iv334dzo7` "Output JSON" (`json_string`, from the AI node), `workflow_input_e1ljcv6up` "Case ID" (`str`, from the workflow input) | Section 3.2 |
| HOD node output (v293) | `workflow_output_smtuumcbw` "Response JSON" (`json_string`) | Section 6 |
| Router after the HOD node | Agent "Route Path Checker", prompt "Read the hodReviewStatus from JSON", boolean route `Status` | `hodReviewStatus` in "Response JSON" (`workflow_output_smtuumcbw`) (6.2) |

Changes needed **in Opus** before this works end to end (not portal work):

1. ~~Add the output~~ Done in v293: "Response JSON", key `workflow_output_smtuumcbw`, type
   `json_string`, not nullable. The portal sends it under that key (`TASK_OUTPUT` in
   `src/lib/opus/tasks.ts`).
2. ~~Map the router~~ Done in v303: "Route Path Checker" reads "Response JSON" (`workflow_input_9mjol22y8`)
   with prompts that set `Status` from `hodReviewStatus` (missing or unreadable → `false`).
   "Procurement Request Input Revision" also receives it (`workflow_input_703kdus1s`), so it gets
   `commentToRequestorR1`.
3. ~~Make the HOD node an off-platform task~~ Done in v291 (handler `human_task`, "Dispatches a task
   to an external system via webhook"). Set its webhook URL to
   `https://{portal host}/api/opus/tasks?taskType=WITH_HOD_R1` with header `x-api-key`. The MCP does not show the node's
   webhook URL, so check it in the Builder. Its `set_values` still lists the old input
   `workflow_input_onupv0hol`; remove it if the Builder shows a warning.
4. **Validation (v303, `build_check_workflow`).** The round-1 path (Input → AI Review → HOD Round 1 →
   Route Path Checker) has no errors. `valid` is still `false` because of later steps, outside this
   spec: no handler on "Select Vendors for RFQ", "Approve Procurement Request - Round 2", "Select
   Vendor", "Approve Purchase Order", "Approve Purchase Order - Round 2", "Update Final Request
   Status" and "Create Purchase Order - Round 2" (which also has no prompts), and an unmapped input on
   the round-2 "Route Path Checker". If Opus refuses to execute an invalid workflow, these must be
   fixed (or disconnected) before an end-to-end test of round 1.
5. **Spec 01 (resolved 2026-12-15).** Call A now sends `workflow_input_d7vg9o0mh` as `json_string`
   (value `JSON.stringify(fields)`, display name "Procurement Request Body"), matching the workflow (spec 01 sections 3.2, 4, 7, 8, 9).

