# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A demo IT hardware procurement portal (stands in for Freshservice) where people raise, approve and decide, and **Opus** (an external workflow platform) does the automated work: AI review, RFQ emails, reminders, quote scoring, PO drafting. Three demo roles, no password: Requester (Aisyah Rahman), HOD (Daniel Lim), IT Procurement (Priya Nair); role is a cookie (`ipp_role`) set from the Start page.

**Source of truth:** `IT-Procurement-Portal-Frontend-Spec.md` (status model §5.1, business rules §8, Redis keys §9, Opus calls §10.2, Opus events §10.3). Changes to individual Opus integration points are specified in `specs/NN-spec-<name>.md` (e.g. `specs/01-spec-newSR.md` replaced call A with the Opus Case API). When a spec changes behaviour, update the main spec section it references too.

## Commands

```bash
npm run dev        # http://localhost:3000, no env vars needed (in-memory store + simulated Opus)
npm run build      # production build (ESLint is skipped during build)
npm run typecheck  # tsc --noEmit — the only static check; there is no test suite or linter script
npm run seed       # with Upstash creds: delete ipp:* keys and reload seed data
curl -X POST -H 'x-demo-secret: demo-reset' http://localhost:3000/api/demo/reset   # reset the running app's store
```

Verify changes by typechecking and clicking the flow through in simulated mode. `GET /api/opus/outbound` shows every portal→Opus payload that was sent or simulated.

## Architecture

Next.js 15 App Router + TypeScript, MUI 7 themed to Material 3, deployed on Vercel (`sin1`).

**Request path.** Pages in `src/app/(app)/{requester,hod,itp}/…` are server components: they call `requireRole()` (`src/lib/session.ts`), read data via `src/lib/repo.ts` / `src/lib/views.ts`, and pass it as props to a client screen in `src/components/screens/`. Screens mutate by `fetch`ing route handlers under `src/app/api/…`, then `router.refresh()`. Route handlers use `apiUser(role)` + `handle()` from `src/lib/api.ts`, which maps `ApiError` (from `workflow.ts`) and `EventError` (from `opus/events.ts`) to JSON error responses (`{ error, fields }`).

**Layers in `src/lib/`:**
- `store/kv.ts` — `KV` interface with two implementations: Upstash Redis (when `KV_REST_API_*` / `UPSTASH_REDIS_REST_*` are set) or an in-memory store that self-seeds and resets on restart. Logical keys get the `ipp:` prefix here. Multi-key writes go through `tx(WriteOp[])` (MULTI/EXEC).
- `repo.ts` — records and indexes per spec §9; `writeSR(sr, activities, extraOps)` writes the SR, its index entries and activity entries in one transaction. Always write a status change and its activity entry together.
- `workflow.ts` — every human action (submit, HOD decision, resubmit, send RFQ, close RFQ, choose vendor, PO reviews, HOD PO revision) with validation and business rules, each ending in a portal→Opus call.
- `rules.ts` — constants and status labels (`REQUESTER_LABEL`, `STAFF_LABEL`, `TASK_STATUS` mapping Opus task types to SR statuses, SST rate, asset threshold).
- `views.ts` — dashboard/queue/badge projections per role; `visibleActivity()` hides internal entries from requesters. Requesters must never see quotation prices or scores.
- `opus/client.ts` — **the only module that talks to Opus.** Calls are labelled A1/A2 (Case API initiate/execute, see spec 01) and B–I (complete an Opus off-platform task). Mode is `live` when `OPUS_BASE_URL` is set, else `simulated`.
- `opus/events.ts` — `handleOpusEvent()` applies Opus→portal events (`AI_REVIEW_COMPLETED`, `TASK_CREATED`, `RFQ_SENT`, …, `CASE_ENDED`); idempotent on `eventId` (SET NX, 7-day TTL). Used by both `POST /api/opus/events` (key-checked via `OPUS_EVENTS_API_KEY`) and the simulator.
- `opus/tasks.ts` — Opus **off-platform tasks** (`POST /api/opus/tasks?taskType=…`, spec 02; the query parameter picks the handler, the SR state is checked as a guard): reads Opus's dispatch envelope (`execution_id`, `inputs`, `callback`), stores the task with its callback token in `opustask:{requestId}` (never on the SR, which is sent to the browser), and completes it by POSTing `{ output_data: { <declared output key>: "<json string>" }, status }` to the callback URL. HOD round 1 (`WITH_HOD_R1`, spec 02), the requester revision (`RETURNED_R1`, spec 03), HOD round 2 (`WITH_HOD_R2`, spec 04), vendor selection (`SELECT_VENDORS`, spec 05), the vendor choice with the scored options (`SCORES_READY`, spec 06), the PO first review with the drafted PO (`PO_FIRST_REVIEW`, spec 07), the HOD's PO revision (`PO_WITH_HOD`, spec 08) and the PO second review (`PO_SECOND_REVIEW`, spec 09) use this, each configured in the `TASKS` table (Opus input/output keys, `revisionRound`, -1 = any round).
- `opus/simulator.ts` + `generators.ts` — in simulated mode, after each call the simulator produces the events Opus would send back and feeds them through the **same** `handleOpusEvent`. Opus-scheduled steps (vendor replies, reminders, AI steps) are triggered via `POST /api/demo/simulate` from the dashed "Simulated Opus" bars in the UI. Generated outputs are deterministic samples.
- `html.ts` — the RFQ email HTML: `sanitizeEmailHtml` (allowlist, no attributes), the portal's standard draft, subject extraction. The email draft comes from an AI agent and the browser editor, so sanitise it before display and before sending.
- `pdf/` — PO PDF via `@react-pdf/renderer` in a route handler (`/api/po/[poId]/pdf`); optional copy to Vercel Blob. `next.config.ts` keeps `@react-pdf/renderer` external and force-includes `pdfkit/js/**` for the PO routes — keep that when touching PDF routes.
- `seed/` — seed data covering every status (see README for which SR is in which state).

**Human decisions are Opus tasks.** For every human step (the HOD rounds, the requester revision, vendor selection, the vendor choice, the PO first review, the HOD's PO revision and the PO second review), Opus dispatches an off-platform task (`opus/tasks.ts`); the person acts in the portal only while the task is open, and `workflow.ts` completes it through the task's callback before writing anything. `TASK_CREATED` events are rejected for every task type since spec 09 (the handler and `TASK_STATUS` are kept for now); `callOpus(...)` remains only for call E (close RFQ).

## Conventions

- **Portal↔Opus JSON is flat** (spec §10.1): one object, no nested objects, lists as comma-separated strings, empty optional values sent as `""` (enforced by `flatten()` in `client.ts`). Exceptions: the Case API execute body (spec 01) wraps inputs in `payload` Variable Objects, the vendor-selection Response JSON (spec 05) carries a `vendors` array of objects, the vendor-choice task (spec 06) receives an `options` array and returns a `selectedOption` object, the PO first-review task (spec 07) receives a `purchaseOrder` object and returns it with a `review` object, the PO revision task (spec 08) receives that output and returns it with a `revision` object, and the PO second-review task (spec 09) receives that and returns it with a `secondReview` object.
- Timestamps are ISO 8601 with `+08:00` (`nowIso()` in `src/lib/format.ts`); UI shows Malaysia Time with the "MYT" label. Money is MYR.
- Never log or record the Opus API key; the outbound log records payloads and results only.
- Opus env vars are server-only (no `NEXT_PUBLIC_`). See `.env.example` / README for the full list (`OPUS_CASE_API_URL`, `OPUS_SR_WORKFLOW_ID`, `OPUS_EVENTS_API_KEY`, `DEMO_RESET_SECRET`, …).
- Vercel functions keep no local files; handlers stay fast (long work happens in Opus).
- Use the role name "IT Procurement" everywhere (not "PO Approver").
