# IT Procurement Request Portal (Demo)

A demo portal that stands in for Freshservice so the IT hardware procurement process can be shown end to end with **Opus** doing the automated work (AI review, RFQ emails, reminders, quote scoring, PO drafting). People raise, approve and decide in the portal; Opus does the rest.

The source of truth is [`IT-Procurement-Portal-Frontend-Spec.md`](./IT-Procurement-Portal-Frontend-Spec.md).

- **Roles:** Requester (Aisyah Rahman), HOD (Daniel Lim), IT Procurement (Priya Nair). Demo login, no password.
- **Stack:** Next.js App Router + TypeScript, MUI themed to Material 3 (light and dark), Roboto, Material Symbols, route handlers under `/api`, Upstash Redis, Vercel Blob, `@react-pdf/renderer`.
- **Times** are shown in Malaysia Time with the "MYT" label. Money is MYR.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

No configuration is needed. With no environment variables set, the app:

- keeps data **in memory** (seeded automatically on first request, reset when the server restarts), and
- runs in **simulated-Opus mode** (see below).

Production build: `npm run build && npm start`.

## Environment variables

See [`.env.example`](./.env.example). All are optional locally.

| Variable | Purpose |
|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) | Upstash Redis. When set, all data is stored there under the `ipp:` key prefix. |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob. When set, a copy of each approved PO PDF is stored in Blob. PDFs are always streamed to the browser on download. |
| `OPUS_BASE_URL`, `OPUS_API_KEY` | Opus API. When `OPUS_BASE_URL` is set, calls A–I are POSTed to Opus (live mode). |
| `OPUS_CASE_API_URL` | Opus Case API base for call A (new SR): `POST /case`, then `POST /case/{caseId}/execute`. Defaults to `https://operator.opus.com/api/v1`. |
| `OPUS_SR_WORKFLOW_ID` | Opus workflow whose case is started on submit (`61aa9914-c838-46ad-87ce-e499747e0e0d`, "IT Procurement Workflow"). Required in live mode. See `specs/01-spec-newSR.md`. |
| `OPUS_EVENTS_API_KEY` | Shared key Opus must send to `POST /api/opus/events` in the `x-api-key` header (or `Authorization: Bearer`). Required in production; optional in dev. |
| `DEMO_RESET_SECRET` | Secret for `POST /api/demo/reset`. Defaults to `demo-reset` outside production. |

## Simulated-Opus mode

When `OPUS_BASE_URL` is not set, the top bar shows a **Simulated Opus** chip. Every portal → Opus call (A–I, spec 10.2) still goes through one client (`src/lib/opus/client.ts`), which:

1. builds and records the flat-JSON payload (view the log at `GET /api/opus/outbound`), then
2. generates the events Opus would send back (AI review result, `TASK_CREATED`, `RFQ_SENT`, `RFQ_CLOSED`, `CASE_ENDED`, ...) and off-platform task dispatches, and feeds them through **the same handler** as `POST /api/opus/events`.

So the whole flow can be clicked through: submit → HOD review → select vendors → RFQ → close and score → choose vendor → PO review → PDF. Steps that Opus runs on its own schedule have dashed **Simulated Opus** bars with buttons: *Simulate next vendor reply* and *Send reminder now* on the RFQ tracker, and *Run AI review / scoring / PO drafting* for requests seeded in those states. Generated AI notes, quotes and scores are deterministic samples, not real AI output.

## Opus events

`POST /api/opus/events` accepts the flat JSON events from spec 10.3 (`AI_REVIEW_COMPLETED`, `TASK_CREATED`, `RFQ_SENT`, `QUOTE_RECEIVED`, `REMINDER_SENT`, `RFQ_CLOSED`, `QUOTE_OPTION_SCORED`, `PO_DRAFTED`, `CASE_ENDED`); since spec 09 `TASK_CREATED` is rejected for every task type, because every human step arrives at `POST /api/opus/tasks`. `eventId` makes calls idempotent (`SET NX` with a 7-day TTL). Every status change and its activity entry are written in one `MULTI` transaction.

```bash
curl -X POST http://localhost:3000/api/opus/events \
  -H 'content-type: application/json' -H 'x-api-key: <OPUS_EVENTS_API_KEY>' \
  -d '{"eventId":"evt-0110","eventType":"REMINDER_SENT","requestId":"SR-1042","rfqId":"RFQ-1042-1","occurredAt":"2026-12-17T09:00:00+08:00","vendorIds":"V-100478","vendorNames":"Kinta IT Solutions"}'
```

## Opus off-platform tasks

`POST /api/opus/tasks?taskType=<type>` receives Opus off-platform task dispatches (same `x-api-key` as `/api/opus/events`). The `taskType` query parameter names the task: `WITH_HOD_R1`, the HOD round-1 review (`specs/02-spec-approveServiceRequestR1.md`), `RETURNED_R1`, the requester's revision after a round-1 return (`specs/03-spec-reviseServiceRequestR1.md`, completed on resubmit with the full revised SR), `WITH_HOD_R2`, the HOD round-2 review (`specs/04-spec-approveServiceRequestR2.md`, Response JSON `workflow_output_13g3m8h3q` = the revised SR + `hodReviewStatusR2` + `commentToRequestorR2`; a round-2 return cancels the SR), and `SELECT_VENDORS`, vendor selection after the HOD approves (`specs/05-spec-selectVendorsForRfq.md`: the SR waits in `RFQ_DRAFTING` until the dispatch arrives with Opus's `emailDraft`; IT Procurement may edit the email, and Response JSON `workflow_output_4yrcn1ys3` = the SR JSON with the email as sent + a `vendors` array), and `SCORES_READY`, the vendor choice once the AI agent has scored the quotations (`specs/06-spec-selectVendorForPurchaseOrder.md`: the dispatch carries every scored option and moves the SR from `SCORING` to **Scores ready**; on Confirm vendor, Response JSON `workflow_output_knuuy8ufm` = the input JSON with `options` replaced by the chosen `selectedOption`; no reason is asked), and `PO_FIRST_REVIEW`, IT Procurement's first review of the PO drafted by the AI agent (`specs/07-spec-approvePurchaseOrder.md`: the dispatch carries the drafted `purchaseOrder` and moves the SR from `PO_DRAFTING` to **PO first review**; on Approve or Send to HOD, Response JSON `workflow_output_rownq3vj2` = the input JSON + a `review` object, with the decision applied to `purchaseOrder`), and `PO_WITH_HOD`, the HOD's revision of a PO sent back in the first review (`specs/08-spec-revisePurchaseOrder.md`: the dispatch carries the first review's Response JSON and opens H3 for the HOD; on Send to IT Procurement, Response JSON `workflow_output_nj1t6dsu5` = the input JSON + a `revision` object, with the revision applied to `purchaseOrder`, and the SR moves to **PO second review**), and `PO_SECOND_REVIEW`, IT Procurement's second review after the HOD's revision (`specs/09-spec-approvePurchaseOrderR2.md`: the dispatch carries the revision's Response JSON and opens the second review on P5; on Approve or Cancel (a comment is required to cancel), Response JSON `workflow_output_hbgcefghl` = the input JSON + a `secondReview` object, with the decision applied to `purchaseOrder`, and the SR moves to **Completed** or **Cancelled**). For `WITH_HOD_R1`: the SR moves to **Waiting for HOD approval · Round 1**, and the HOD's decision is sent back on the task's callback in its "Response JSON" output `workflow_output_smtuumcbw` (the SR JSON + `hodReviewStatus` + `commentToRequestorR1`). The callback token is kept in `opustask:{requestId}`, never on the SR. In simulated mode the dispatch is generated after submit (or by *Run AI review* on SR-1049), and callbacks use `sim://` URLs that are logged, not sent.

## Reset and seed

- `npm run seed`: with Upstash credentials, deletes only `ipp:` keys (`SCAN` + `DEL`, never `FLUSHDB`) and reloads the seed data. Without credentials it explains that the in-memory store seeds itself.
- `POST /api/demo/reset` (header `x-demo-secret`): same, against whatever store the running app uses.

```bash
curl -X POST -H 'x-demo-secret: demo-reset' http://localhost:3000/api/demo/reset
```

The seed data gives every screen content: requests in every status (e.g. SR-1031 returned, SR-1035 / PO-DEMO-0039 in the PO second review with its Opus task open, SR-1036 / PO-DEMO-0041 with the HOD with its Opus revision task open, SR-1037 scores ready, SR-1040 / PO-DEMO-0040 in the PO first review with its Opus task open, SR-1043 Opus drafting the PO, SR-1042 waiting for quotes, SR-1046 with the HOD in round 1, SR-1047 select vendors, SR-1051 approved with Opus drafting the RFQ email, SR-1019 cancelled, two completed, a draft), five registered vendors and a nine-item hardware catalogue. All emails use `.example` domains.

## Project layout

```
src/app/                 routes (S0 start, (app)/requester|hod|itp screens, api/ route handlers)
src/components/          app shell, theme (M3 tokens), shared UI, screens/
src/lib/store/kv.ts      storage abstraction: Upstash Redis or in-memory
src/lib/repo.ts          records and indexes (spec section 9 keys)
src/lib/workflow.ts      portal actions and business rules (section 8)
src/lib/opus/            Opus client, event handler, simulator, generators
src/lib/seed/            seed data and reset
src/lib/pdf/             PO PDF (@react-pdf/renderer) and Blob copy
scripts/seed.ts          npm run seed
```
