# 01 · New service request submission → Opus case

| | |
|---|---|
| Spec id | `01-spec-newSR` |
| Status | Draft |
| Date | 2026-12-15 |
| Changes | Section 10.2 call **A** of `IT-Procurement-Portal-Frontend-Spec.md` |
| Code touched | `src/lib/opus/client.ts`, `src/lib/workflow.ts` (`saveRequest`), `src/lib/rules.ts`, `.env.example` |
| Opus reference | [Case API introduction](https://developer.opus.com/api-reference/v1-case/case-introduction), [Initiate case](https://developer.opus.com/api-reference/v1-case/initiate-case), [Execute case](https://developer.opus.com/api-reference/v1-case/execute-case) |

## 1. Goal

When a requester submits a new service request (screen R1, **Submit request**), the portal must
create a real **Opus case** in the SR workflow, start it with the request data, keep the case id on the SR,
and move the SR to the **AI agent checks** status.

Today call A is a single placeholder `POST {OPUS_BASE_URL}/workflows/it-procurement-intake/start`
and the case id is faked as `case-{n}`. This spec replaces that with the Opus Case API two-step
**initiate case → execute case** flow.

## 2. Configuration

Add to `.env.example`, Vercel (Production, Preview, Development) and local `.env.local`:

```bash
# Opus Case API (call A). Defaults to https://operator.opus.com/api/v1 when unset.
OPUS_CASE_API_URL=https://operator.opus.com/api/v1
# Opus workflow whose case is started when a new service request is submitted (call A)
OPUS_SR_WORKFLOW_ID=61aa9914-c838-46ad-87ce-e499747e0e0d
```

- Both are read only on the server (`src/lib/opus/client.ts`), never exposed with `NEXT_PUBLIC_`.
- `OPUS_API_KEY` (existing) is the Opus API key, sent as `x-service-key`.
- Call A has its own base URL (`OPUS_CASE_API_URL`) because calls B–I still use `OPUS_BASE_URL`
  with placeholder task paths (`/tasks/{id}/complete`, `/rfq/close`) that are not part of the Opus Case API.
- Live or simulated mode is unchanged: live when `OPUS_BASE_URL` is set, simulated otherwise.
- In live mode a missing `OPUS_SR_WORKFLOW_ID` or `OPUS_API_KEY` is a configuration error:
  submit fails with HTTP 500 `"Opus workflow is not configured"` and the SR stays `DRAFT`.
- In simulated mode both are optional (the workflow id is recorded in the outbound log if present).

## 3. Flow

```
Requester ──Submit──▶ POST /api/requests { ...fields, submit: true }
                         │ 1. validate (unchanged)
                         │ 2. save SR (status DRAFT, requestId assigned)
                         │ 3. Initiate case   POST https://operator.opus.com/api/v1/case  ◀── caseId
                         │ 4. store caseId on SR (opusCaseId)
                         │ 5. Execute case    POST https://operator.opus.com/api/v1/case/{caseId}/execute
                         │ 6. status → AI_REVIEW ("AI agent checks"), submittedAt, activity
                         ▼
                  { requestId, status: "AI_REVIEW", opusCaseId }
```

Endpoints (base URL `https://operator.opus.com/api/v1`, configurable as `OPUS_CASE_API_URL`):

| Step | Method | URL |
|---|---|---|
| Initiate case | `POST` | `https://operator.opus.com/api/v1/case` |
| Execute case | `POST` | `https://operator.opus.com/api/v1/case/{caseId}/execute` |

All calls send:

```http
x-service-key: {OPUS_API_KEY}
content-type: application/json
```

`x-service-key` carries the raw key (no `Bearer`). No other auth header is sent to the Case API.

### 3.1 Step 3 · Initiate case

```http
POST https://operator.opus.com/api/v1/case
```

| Body field | Type | Required | Value |
|---|---|---|---|
| `workflowId` | string (UUID) | yes | `OPUS_SR_WORKFLOW_ID` |
| `title` | string | no | `"{requestId} · {hardwareType} × {quantity}"`, shown in the Opus UI |
| `description` | string | no | `"New IT service request {requestId} from {requesterName}"`, shown in the Opus UI |

`workflowVersionId` / `workflowVersionNumber` are **not** sent, so the case runs the workflow's
latest active version.

```json
{
  "workflowId": "61aa9914-c838-46ad-87ce-e499747e0e0d",
  "title": "SR-1042 · 27-inch monitor × 5",
  "description": "New IT service request SR-1042 from Aisyah Rahman"
}
```

Response **201 Created**:

```json
{ "caseId": "0f6b2c1e-…" }
```

- `caseId` is required; a 2xx response without a non-empty `caseId` is treated as a failure.
- `caseId` is saved to `ServiceRequest.opusCaseId` before step 5, so it is kept even if execute fails.

### 3.2 Step 5 · Execute case

```http
POST https://operator.opus.com/api/v1/case/{caseId}/execute
```

The case id goes in the **URL path** (URL-encoded), not in the body. The body has one required key,
`payload`: one entry per workflow input, keyed by the input's variable name, each a Variable Object.

| Variable Object field | Required | Notes |
|---|---|---|
| `value` | yes | the input value |
| `type` | yes | the input's declared type in the workflow. The Case API docs list `str`, `float`, `bool`, `date`, `file`, `array`, `array_files`, `object`; the SR workflow declares the fields input as `json_string` (see below) |
| `displayName` | no, but sent | the input's name in the Opus UI (Opus warns that omitting it may cause display glitches) |
| `typeDefinition` | no | not sent |

Two workflow inputs are sent:

| Opus input (`payload` key) | `type` | `value` | `displayName` |
|---|---|---|---|
| `workflow_input_d7vg9o0mh` | `json_string` | All SR fields as one JSON object (section 4), **serialised as a string** with `JSON.stringify` | `Procurement Request Body` |
| `workflow_input_jqbe3hpl4` | `str` | The `caseId` returned by step 3 | `Case ID` |

Types and display names are those of the workflow's Input node ("IT Procurement Workflow"
`61aa9914-c838-46ad-87ce-e499747e0e0d` v279, read through the Opus MCP on 2026-12-15).
`workflow_input_d7vg9o0mh` is a `json_string`: its `value` is a **string** holding the JSON, not a
nested object. The AI review node reads it as "Input JSON" (`json_string`).

```json
{
  "payload": {
    "workflow_input_d7vg9o0mh": {
      "value": "{\"requestId\":\"SR-1042\", … see section 4 …}",
      "type": "json_string",
      "displayName": "Procurement Request Body"
    },
    "workflow_input_jqbe3hpl4": {
      "value": "0f6b2c1e-…",
      "type": "str",
      "displayName": "Case ID"
    }
  }
}
```

`callbackUrl` is **not** sent: the portal already receives Opus results through
`POST /api/opus/events` (main spec 10.3).

Response **201 Created**:

```json
{ "success": true, "caseId": "0f6b2c1e-…", "message": "…" }
```

- Success means HTTP 2xx **and** `success: true`. A response with `success: false` or an `error`
  object is a failure.
- Execution is asynchronous: 201 means the case is queued, not finished.

### 3.3 Step 6 · Status change

Only after a successful execute:

- `status` = `AI_REVIEW`
- `submittedAt` = `updatedAt` = now (MYT ISO, e.g. `2026-12-15T09:30:00+08:00`)
- activity: `Request submitted` (actor: requester), then `Opus case {caseId} started` (actor `OPUS`)
- Labels for `AI_REVIEW` change to **AI agent checks** for every role
  (`REQUESTER_LABEL` and `STAFF_LABEL` in `src/lib/rules.ts`, and section 5.1 of the main spec).
  Chip colour stays the same.

The SR then waits for Opus's HOD round-1 off-platform task, which arrives at
`POST /api/opus/tasks?taskType=WITH_HOD_R1` with the AI result (`specs/02-spec-approveServiceRequestR1.md`).
(Before spec 02 it waited for `AI_REVIEW_COMPLETED` and `TASK_CREATED (HOD_SR_REVIEW)` events.)

## 4. Fields JSON (`workflow_input_d7vg9o0mh` value)

Same keys and types as today's call A payload, as one JSON object. It is sent as a **string**
(`JSON.stringify(fields)`, type `json_string`); shown here before serialising:

```json
{
  "requestId": "SR-1042",
  "opusCaseId": "0f6b2c1e-…",
  "submittedAt": "2026-12-15T09:30:00+08:00",
  "status": "SUBMITTED",
  "revisionRound": 0,
  "requesterName": "Aisyah Rahman",
  "requesterEmail": "aisyah.rahman@company.example",
  "country": "Malaysia",
  "businessUnit": "GB",
  "companyName": "Gamuda Berhad",
  "departmentName": "Information Technology",
  "costCentre": "IT-1100",
  "requestType": "Request new asset",
  "hardwareType": "27-inch monitor",
  "placeholderUnitPrice": 900.00,
  "currency": "MYR",
  "quantity": 5,
  "estimatedTotal": 4500.00,
  "requestedFor": "aisyah.rahman@company.example, wei.tan@company.example",
  "description": "Height-adjustable stand and USB-C input.",
  "deliveryAddress": "Head office, Level 5, IT Infrastructure team",
  "neededBy": "2026-12-30",
  "hodName": "Daniel Lim",
  "hodEmail": "daniel.lim@company.example",
  "justification": "The infrastructure team is moving to dual-screen workstations."
}
```

Rules (unchanged from main spec 10.1):
- flat object, no nesting; arrays joined with `", "`;
- empty optional values sent as `""`, never omitted;
- numbers as numbers, dates as `YYYY-MM-DD`, timestamps as ISO with `+08:00`.

`opusCaseId` is new in this object, so the workflow can read it from either input.

## 5. Errors and retries

| Failure | SR after failure | Response to UI | UI message |
|---|---|---|---|
| Validation | not saved / stays `DRAFT` | 422 + field errors | highlighted fields (unchanged) |
| `OPUS_SR_WORKFLOW_ID` or `OPUS_API_KEY` missing (live) | `DRAFT` | 500 | "Opus workflow is not configured. Contact the administrator." |
| Initiate **401** (key missing, invalid or expired) or **404** (workflow not found) | `DRAFT`, `opusCaseId` = `""` | 500 | same as above (configuration problem) |
| Initiate other error, timeout, or no `caseId` | `DRAFT`, `opusCaseId` = `""` | 502 | "We couldn't submit to Opus. Your request is saved as a draft; try again." |
| Execute **401** | `DRAFT`, `opusCaseId` kept | 500 | configuration message |
| Execute **404** (case not found) | `DRAFT`, `opusCaseId` cleared | 502 | try-again message; the next submit initiates a new case |
| Execute other error, timeout, or `success` not `true` | `DRAFT`, `opusCaseId` kept | 502 | try-again message |

- Timeout per Opus call: 15 s.
- Error responses for a saved SR include its `requestId`. On a brand-new request the form then
  reopens that draft (`/requester/new?draft={id}&failed=1`) with the error shown, so a retry
  does not create a second SR.
- Retry = the requester presses **Submit** again on the draft (`draftId` sent).
  If the draft already has an `opusCaseId`, step 3 is **skipped** and execute is retried with that
  case id, so no orphan cases are created.
- A draft that already has status `AI_REVIEW` or later cannot be submitted again (409, unchanged).
- Both calls are written to the outbound log (`recordOutbound`) with their HTTP status, including failures.
  `OPUS_API_KEY` is never logged.

## 6. Simulated mode (`OPUS_BASE_URL` unset)

- No HTTP calls to Opus.
- Initiate returns a generated case id `sim-case-{requestId digits}-{4 random hex}`.
- Execute is recorded with the exact body of section 3.2, then the simulator sends the HOD round-1
  off-platform task dispatch through the same handler as `POST /api/opus/tasks` (spec 02, section 7).
- Outbound log shows two entries: `A1 · Initiate case` and `A2 · Execute case`, each with the path
  it would call (`POST /case`, `POST /case/{caseId}/execute`).

## 7. Implementation notes

- `client.ts`:
  - `caseApiBase()` = `OPUS_CASE_API_URL` (trailing `/` removed), default `https://operator.opus.com/api/v1`.
  - `initiateCase(requestId, title, description): Promise<string>` → `POST /case`.
  - `executeCase(caseId, fields): Promise<void>` → `POST /case/{encodeURIComponent(caseId)}/execute`
    with `{ payload }`; checks `success === true`.
  - `workflow_input_d7vg9o0mh` = `{ value: JSON.stringify(flatten(fields)), type: "json_string", displayName: "Procurement Request Body" }`.
  - Case API requests send only `x-service-key` and `content-type`.
  - Keep `callOpus` and `OPUS_BASE_URL` for calls B–I (unchanged).
- `CallId` / `CALL_NAMES`: replace `A` with `A1` "Initiate case" and `A2` "Execute case".
- The two input names, their types and their `displayName`s are constants in `client.ts`
  (`INPUT_SR_FIELDS_DISPLAY = "Procurement Request Body"`).
- `workflow.ts saveRequest(submit=true)`: save the SR as `DRAFT` first, then
  initiate → persist `opusCaseId` → execute → set `AI_REVIEW`. Remove the fake
  `case-${id.slice(3)}` id. Return `opusCaseId` in the response.
- Seed data keeps its fake `case-…` ids (demo only).
- Resubmission after HOD return (call C) is **out of scope**; it still completes the
  `REQUESTER_REVISION` task on the existing case.

## 8. Acceptance criteria

1. With live Opus configured, submitting a valid request calls `POST https://operator.opus.com/api/v1/case` once with
   `workflowId` `61aa9914-c838-46ad-87ce-e499747e0e0d`, and creates exactly one case.
2. It then calls `POST https://operator.opus.com/api/v1/case/{caseId}/execute` with a `payload` holding all section 4
   fields as a `json_string` (the JSON serialised to a string) in `workflow_input_d7vg9o0mh` and the case id as a `str` in `workflow_input_jqbe3hpl4`.
3. Both calls send `x-service-key` and no other auth header.
4. The SR stores that case id in `opusCaseId`, and its status shows **AI agent checks** to requester,
   HOD and IT Procurement.
5. If initiate fails, the SR stays a draft with no case id; if execute fails (other than 404), it stays a draft
   with the case id, and the next submit reuses that case id without calling initiate.
6. Simulated mode still runs the full demo end to end, with A1 and A2 in the outbound log.
7. `npm run build` and type-check pass.

## 9. Open questions

Answered by the Opus docs: endpoints, auth header, `caseId` field, execute body shape, and that
`title` / `description` are optional.

Still open (check in the workflow's input node, or with `GET /workflow/{workflowId}`):

1. ~~Workflow id~~ Decided 2026-12-15: `61aa9914-c838-46ad-87ce-e499747e0e0d` ("IT Procurement
   Workflow", workspace "Opus Delivery Pod"), replacing `6c9f4664-…`, which no workspace showed.
2. ~~Input variable names~~ Confirmed in the workflow: `workflow_input_d7vg9o0mh` and
   `workflow_input_jqbe3hpl4`.
3. ~~Declared type of `workflow_input_d7vg9o0mh`~~ Decided 2026-12-15: `json_string` (the workflow's
   declared type), value `JSON.stringify(fields)`. `json_string` is not in the Case API docs' type list,
   so check the first live execute: if Opus rejects it, the fallback is `type: "str"` with the same
   string value.
4. ~~`displayName`s~~ Confirmed in the workflow: `"Procurement Request Body"` and `"Case ID"`.
5. Calls B–I: real Opus endpoints are still unknown; they stay on `OPUS_BASE_URL` placeholders.
