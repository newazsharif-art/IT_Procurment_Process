# IT Procurement Request Portal (Demo): Frontend Specification

| | |
|---|---|
| Version | 0.1 (draft), 15 Dec 2026 |
| Source process | *IT Procurement Process for Opus.pdf* (Nicholas) |
| UI design | Claude Design canvas: https://claude.ai/artifact/9ndfTCzShsjPrtba6NFPrm |
| Process map and decisions | https://claude.ai/artifact/4QNrHu6ALBgsHvmGj8ra1H |
| Times | All times are Malaysia Time (MYT, UTC+8, `Asia/Kuala_Lumpur`) |

---

## 1. Purpose

Gamuda raises IT hardware requests in Freshservice, approves them by email, and runs sourcing and PO creation by hand. The demo shows the same process automated with **Opus** workflows.

We have no access to Gamuda's Freshservice, so this portal stands in for it. The portal:

- lets a **Requester** raise and track a hardware request;
- lets the **HOD** approve or return requests and revise a PO when asked;
- lets **IT Procurement** choose vendors for the RFQ, compare AI-scored quotations, choose the vendor and approve the AI-drafted PO;
- shows the approved PO as a PDF.

Opus does the automated work: AI review of the request, RFQ emails, reminders, reading vendor replies, scoring quotations and drafting the PO. The portal never does that work itself. It shows the results and records human decisions.

## 2. Scope

### In scope

- Demo login by role (no password)
- Dashboards for each role: status counts, pending items, recent activity
- New request, my requests, request detail with timeline, revise after return
- HOD approval inbox, request review with AI suggestion, PO revision
- IT Procurement work queue, vendor selection and RFQ, RFQ tracker, quotation scoring and vendor choice, PO review, PO PDF
- Light and dark theme
- Integration with Opus through the portal backend (Section 10)

### Out of scope

- e-Management Paper, budget check, supplier qualification, Ariba RFP, eAuction and waiver, Ariba award
- Registering a new vendor. Only registered vendors are used
- Goods receipt, invoice, payment
- Finance asset number step
- No-quote or no-acceptable-quote path
- Rejecting the PO in IT Procurement's first review
- Withdrawing a request
- Email or push notifications. Everything is visible in the portal
- More than one item per request
- Mobile and tablet layouts. Desktop only, designed at 1440 px

## 3. Technology and architecture

| Layer | Choice |
|---|---|
| Hosting | **Vercel** |
| App | **Next.js (App Router)** with TypeScript. Frontend and portal API in one project |
| UI | **MUI (Material UI)** themed to Material Design 3 |
| Font | Roboto (400, 500, 700), via `next/font` |
| Icons | Material Symbols, outlined |
| Portal API | Next.js route handlers under `/api/...`, running as Vercel Functions (Node.js runtime) |
| Data store | **Upstash Redis**, added from the Vercel Marketplace, using the `@upstash/redis` HTTP client (Section 9) |
| Files | **Vercel Blob** for copies of quotation attachments and generated PO PDFs |
| PO PDF | Generated in a route handler with `@react-pdf/renderer`. No headless browser |
| Integration | REST to and from Opus |

```
 Browser (Next.js pages, MUI)
        │  fetch /api/... (JSON)
        ▼
 Next.js route handlers ──────────► Opus
 (Vercel Functions)                  • start workflow (API trigger)
   │  stores SRs, vendors,           • complete off-platform task (callback)
   │  RFQs, POs, activity            • close RFQ early
   ▼
 Upstash Redis  ◄───────────────── Opus External Service node
 Vercel Blob                         POST /api/opus/events
                                     (AI review, RFQ sent, quote received,
                                      reminder sent, scores, PO draft, tasks)
                                     POST /api/opus/tasks?taskType=…
                                     (off-platform tasks: HOD approval)
```

**Deployment notes:**

- **Environment variables:**
  - `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or the `UPSTASH_REDIS_*` names), added by the Marketplace integration
  - `BLOB_READ_WRITE_TOKEN`
  - `OPUS_BASE_URL` and `OPUS_API_KEY` for calls to Opus
  - `OPUS_EVENTS_API_KEY`, which Opus must send to `/api/opus/events` and `/api/opus/tasks`
- **Vercel Deployment Protection must not block `/api/opus/events` or `/api/opus/tasks`.** Either leave the deployment public and rely on the demo login plus the API key on that route, or use Vercel's "Protection Bypass for Automation" secret in Opus's calls.
- **No local files.** The function file system is temporary, so nothing is written to disk. PDFs go to Vercel Blob, or are streamed straight to the browser.
- **Fast handlers.** Every handler finishes quickly; long work (scoring, drafting) happens in Opus, not in the portal.

- **The portal data store is the source of truth for what the UI shows.** Opus pushes events to the portal, and the portal stores them.
- **Every human decision is an Opus off-platform task.** When Opus needs a person, it calls `POST /api/opus/tasks?taskType=…` with the task's input and a callback (specs 02 to 09). The person acts in the portal, and the portal completes the task by calling Opus's callback with the decision.
- **All JSON between the portal and Opus is flat:** one object, no nested objects. Lists are sent as comma-separated strings.

## 4. Roles and demo login

| Role | Sample person | Department | What they do |
|---|---|---|---|
| Requester | Aisyah Rahman | Information Technology | Raises, tracks and revises requests |
| HOD | Daniel Lim | Information Technology | Approves or returns requests; revises POs when IT Procurement asks |
| IT Procurement | Priya Nair | IT Procurement | Chooses vendors, chooses the quote, approves or cancels the PO |

"PO Approver" in the source PDF is the same role as IT Procurement. Use the name **IT Procurement** everywhere.

**Demo login:** the Start page has one button per role. There is no password. The chosen role is kept in the session. The **View as** dropdown in the top bar switches role at any time. **Log out** returns to Start.

## 5. End-to-end flow

```
Requester submits SR
  → Opus AI agent reviews every field
  → HOD review, round 1 ── Return ──► Requester revises (no AI re-check)
        │ Approve                         → HOD review, round 2 ── Return ──► SR cancelled
        ▼                                         │ Approve
  IT Procurement selects vendors ◄────────────────┘
  → Opus emails the RFQ (one email per vendor)
  → Opus Scheduler sends a reminder to vendors who haven't replied
  → Opus reads replies from the mailbox as they arrive
  → At the deadline, when all vendors have replied, or on "Close RFQ now":
      AI agent scores every quoted option (% with breakdown, no recommendation)
  → IT Procurement chooses the vendor option
  → AI agent drafts the PO
  → IT Procurement first review ── Approve (own edits allowed) ──► PO approved
        │ Send to HOD
        ▼
     HOD revises non-PO fields and comments
  → IT Procurement second review ── Approve ──► PO approved
                                   └─ Cancel ──► PO cancelled
  → Approved PO shown as PDF
```

### 5.1 Status model

The portal stores one `status` per service request (SR).

| Status | Meaning | Shown to requester as | Owner of next step |
|---|---|---|---|
| `DRAFT` | Saved, not submitted | Draft | Requester |
| `AI_REVIEW` | Submitted; Opus case started, AI agent checking | AI agent checks | Opus |
| `WITH_HOD` | Waiting for HOD (round 1 or 2) | Round 1: Waiting for HOD approval · Round 1. Round 2: Waiting for HOD approval · Round 2 | HOD |
| `RETURNED` | HOD returned it in round 1 | Returned to requester · Round 1 | Requester |
| `RFQ_DRAFTING` | HOD approved; Opus drafting the RFQ email (`specs/05-spec-selectVendorsForRfq.md`). Staff label: Drafting RFQ email | With IT Procurement | Opus |
| `SELECT_VENDORS` | Opus opened the vendor-selection task; IT Procurement to choose vendors and send the RFQ email | With IT Procurement | IT Procurement |
| `WAITING_FOR_QUOTES` | RFQ sent; collecting replies | Waiting for quotes | Opus and vendors |
| `SCORING` | RFQ closed; AI agent scoring | Waiting for quotes | Opus |
| `SCORES_READY` | Opus opened the vendor-choice task with the scored options (`specs/06-spec-selectVendorForPurchaseOrder.md`); IT Procurement to choose | With IT Procurement | IT Procurement |
| `PO_DRAFTING` | AI agent drafting the PO | With IT Procurement | Opus |
| `PO_FIRST_REVIEW` | Opus opened the PO first-review task with the drafted PO (`specs/07-spec-approvePurchaseOrder.md`); IT Procurement first review | With IT Procurement | IT Procurement |
| `PO_WITH_HOD` | Sent to the HOD; HOD revises the PO once Opus opens the "Purchase Order Revision" task (`specs/08-spec-revisePurchaseOrder.md`) | With HOD | HOD |
| `PO_SECOND_REVIEW` | HOD sent the revision; IT Procurement second review once Opus opens the "Approve Purchase Order - Round 2" task (`specs/09-spec-approvePurchaseOrderR2.md`) | With IT Procurement | IT Procurement |
| `COMPLETED` | PO approved | Completed | — |
| `CANCELLED` | Returned twice by the HOD, or PO cancelled in second review | Cancelled | — |

`revisionRound` is 0 for the first HOD review and 1 after the requester resubmits.

Round-1 labels ("Waiting for HOD approval · Round 1", "Returned to requester · Round 1") are the same
for every role, staff included (`specs/02-spec-approveServiceRequestR1.md` section 4). The status
codes do not change; the round comes from `revisionRound`.

## 6. Layout, navigation and design system

### 6.1 Page shell

- **Top app bar** (64 px): app mark, "IT Procurement Request Portal", a "Demo" chip; on the right, the **View as [role]** dropdown, a light/dark theme toggle and the user's avatar with name and department.
- **View as dropdown:** Requester, HOD, IT Procurement (each with the person's name), a divider, then **Log out**. Choosing a role opens that role's dashboard.
- **Left navigation drawer** (280 px), with role-specific items. The current item is highlighted. Badges show counts of items waiting for the user.

| Role | Drawer items (badge) |
|---|---|
| Requester | Dashboard, New request, My requests (items needing action) |
| HOD | Dashboard, Approvals (SRs waiting), PO revisions (POs waiting) |
| IT Procurement | Dashboard, Work queue (all open items), RFQs, Quotations (scores ready), Purchase orders (POs to review) |

RFQs, Quotations and Purchase orders are the work queue filtered to that stage. They use the work-queue table layout (P1).

### 6.2 Routes

| Screen | Route |
|---|---|
| S0 Start | `/` |
| R0 Requester dashboard | `/requester` |
| R1 New request | `/requester/new` (`?draft=:id` to continue a draft) |
| R2 My requests | `/requester/requests` |
| R3 Request detail | `/requester/requests/:srId` |
| R4 Revise request | `/requester/requests/:srId/revise` |
| H0 HOD dashboard | `/hod` |
| H1 Approvals inbox | `/hod/approvals` (`?tab=po` for PO revisions) |
| H2 Review request | `/hod/requests/:srId` |
| H3 Revise PO | `/hod/po/:poId` |
| P0 IT Procurement dashboard | `/itp` |
| P1 Work queue | `/itp/queue` (`/itp/rfqs`, `/itp/quotations`, `/itp/purchase-orders` are filtered views) |
| P2 Select vendors | `/itp/requests/:srId/vendors` |
| P3 RFQ tracker | `/itp/requests/:srId/rfq` |
| P4 Quotation scoring | `/itp/requests/:srId/quotations` |
| P5 Review PO | `/itp/po/:poId` |
| P6 PO PDF | `/itp/po/:poId/pdf` (also reachable by the requester and HOD from R3 and H3 once approved) |

### 6.3 Theme

Material 3 colour scheme generated from seed **#2459A8** (deep blue). Light and dark themes are both required. The toggle in the top bar switches them, and the choice is remembered per browser.

| Token | Light | Dark | Used for |
|---|---|---|---|
| primary | #2459A8 | #ADC6FF | Main buttons, active nav, focused fields |
| onPrimary | #FFFFFF | #002E69 | |
| primaryContainer | #D7E2FF | #0D4490 | Estimated-cost card, selected rows |
| onPrimaryContainer | #001A41 | #D7E2FF | |
| secondaryContainer | #DCE2F9 | #3E4759 | Chips, step numbers |
| onSecondaryContainer | #141B2C | #DCE2F9 | |
| tertiaryContainer | #FBD7FC | #573E5C | **Everything produced by the AI agent** |
| onTertiaryContainer | #2A1330 | #FBD7FC | |
| background | #F9F9FF | #111318 | Page |
| surfaceContainerLow | #F3F3FA | #191C20 | Cards, forms |
| surfaceContainer | #EDEDF4 | #1D2024 | Info boxes |
| surfaceContainerHigh | #E7E8EE | #282A2F | |
| onSurface | #1A1B20 | #E2E2E9 | Text |
| onSurfaceVariant | #44474F | #C4C6D0 | Secondary text, labels |
| outline | #74777F | #8E9099 | Field outlines |
| outlineVariant | #C4C6D0 | #44474F | Dividers |
| error / errorContainer | #BA1A1A / #FFDAD6 | #FFB4AB / #93000A | Cancelled, flags |
| success container | #B7F1BF | #005226 | Completed, "no issues" |
| warning container | #FFDEA6 | #5C4300 | Returned, waiting, reminders |

**Colour coding of actors:** tertiary (pink-purple) marks AI-agent output, primary marks Opus automation, and secondary marks a person's task. The overview board's legend uses the same colours.

Type uses the Material 3 type scale in Roboto. Forms use outlined text fields. Buttons are filled for the main action and text for secondary actions.

### 6.4 Formatting

- Dates: `15 Dec 2026`. Date with time: `15 Dec, 10:06 MYT` (add the year when it isn't the current year).
- Money: `RM 4,500` in summaries, `RM 845.00` on the PO. Currency is MYR.
- SR ids: `SR-1042`. PO ids: `PO-DEMO-0042` (the "DEMO" makes clear it isn't a real SAP PO).
- Activity entries name the actor: a person's name, "Opus", "Opus Scheduler" or "AI agent".

## 7. Screens

Each screen below matches the artboard of the same id on the design canvas. Sample data on the canvas is illustrative.

### S0 · Start

- Centred card: app mark, title, Demo chip, "Choose who you want to log in as. Each role opens its own dashboard."
- Three large buttons, each with avatar initials, role and one line:
  - **Log in as Requester**: Aisyah Rahman, raise and track requests → R0
  - **Log in as HOD**: Daniel Lim, approve requests, revise POs → H0
  - **Log in as IT Procurement**: Priya Nair, source vendors, approve POs → P0
- Note: "Demo only: no password needed. People and data are samples. You can switch role later from the View as menu."

### Dashboards (R0, H0, P0)

All three dashboards share one layout:

1. Greeting ("Good morning, Aisyah"), today's date and "N items need your action".
2. A row of **status count cards**. Each card links to the matching filtered list.
3. **My pending items**: the items waiting for this user, oldest first, each with a status chip and one action button.
4. **Recent activity**: the latest events on the user's items, with actor and time.

| Dashboard | Count cards | Pending item actions |
|---|---|---|
| R0 Requester | Returned to me · With HOD · With IT Procurement · Completed · Cancelled | Revise (returned SR), Continue (draft) |
| H0 HOD | Requests to review · Final-round requests · PO revisions · Approved this month · Returned this month | Review (SR, shows AI result chip "AI: 2 notes" / "AI: no issues" and "Final round"), Revise (PO) |
| P0 IT Procurement | Select vendors · Waiting for quotes · Scores ready · PO to review · POs approved this month | Select vendors, Choose vendor, Review PO (first review or "Back from HOD" second review) |

R0 also has a **New request** button.

### R1 · New request

Form in three sections, with a side panel.

**Organisation**

| Field | Type | Required | Notes |
|---|---|---|---|
| Country | Select | Yes | Default from user profile (Malaysia) |
| Business unit | Select | Yes | e.g. GB, GL, GE. Default from profile |
| Company | Select | Yes | e.g. Gamuda Berhad. Default from profile |
| Department | Select | Yes | Default from profile |
| Cost centre | Text | Yes | e.g. IT-1100 |
| Request type | Select | Yes | "Request new asset" for the demo |

**Item** (one item per request)

| Field | Type | Required | Notes |
|---|---|---|---|
| Hardware type | Select from the hardware catalogue | Yes | Shown as "27-inch monitor \| RM 900". Helper: "Placeholder price per unit. IT Procurement picks the exact model." |
| Quantity | Integer ≥ 1 | Yes | Helper: "One per team member" |
| Requested for (emails) | Text, comma-separated emails | Yes | The people who will use the items |
| Description (optional) | Multi-line text, max 1,000 characters | No | Placeholder: "Add any extra detail, such as a preferred brand, specification or accessories". Helper: "Optional. Extra detail for IT Procurement and your HOD." |

**Delivery**

| Field | Type | Required | Notes |
|---|---|---|---|
| Delivery address | Text | Yes | e.g. "Head office, Level 5, IT Infrastructure team" |
| Needed by | Date, later than today | Yes | Used to flag late quotes and copied into the PO |

**Approval and justification**

| Field | Type | Required | Notes |
|---|---|---|---|
| HOD (approver) | Select person | Yes | Default from profile. Shown as "Daniel Lim · email" |
| Justification | Multi-line text | Yes | Why the items are needed |

**Side panel**

- **Estimated cost** card: quantity × placeholder unit price ("RM 4,500, 5 × RM 900 placeholder price"). Updates as the user types. Wording should make clear it is indicative and that the final price comes from the vendor's quotation.
- **What happens next**: 1 AI agent checks every field · 2 HOD reviews, with the AI agent's suggestion · 3 IT Procurement requests quotes from registered vendors · 4 PO approved.
- Info note: "If your HOD returns the request, you can revise it once. A second rejection cancels it."

**Actions:** **Save draft** (stores `DRAFT`, no Opus call) and **Submit request**. Submit validates the required fields, stores the SR with status `AI_REVIEW`, and starts the Opus intake workflow (Section 10.2, call A).
### R2 · My requests

- Header with **New request** button.
- Filter chips with counts: All · Needs my action · In progress · Completed · Cancelled.
- Banner when a request has been returned: "SR-1031 was returned by Daniel Lim. Revise and resubmit it. This is the last round." with a **Revise request** button.
- Table: Request (id + item) · Qty · Submitted · Status (chip) · Next step (who and what, e.g. "IT Procurement · quote deadline 18 Dec, 17:00 MYT", "Daniel Lim · round 1 of 2", "You · resubmit for round 2 of 2") · Open.

### R3 · Request detail and timeline

- Title "SR-1042 · 27-inch monitor × 5" with status chip.
- **Progress stepper:** Submitted → HOD approved → Quotes from vendors → Vendor chosen → PO approved.
- **Request details** (read-only): Company (company · business unit · country), Department, Cost centre, Request type, Hardware type (with placeholder price), Quantity (with estimate), Requested by, HOD, Delivery address, Needed by, Description (hidden when empty), Justification.
- **Activity** timeline, newest first, with actor, time in MYT and any comment. Example: Quote deadline · RFQ emailed to 3 vendors (Opus) · Vendors selected (Priya Nair) · Approved by Daniel Lim with comment · AI agent check complete · Request submitted.
- When status is `RETURNED`, show a **Revise** button. When `COMPLETED`, show a link to the PO PDF.
- **The requester doesn't see vendor scores or prices from quotations.** That's IT Procurement's information.

### R4 · Revise a rejected request

- Title "Revise SR-1031 · Wireless mouse", chip "Round 2 of 2".
- HOD's return comment, with name and time.
- Warning: "If the HOD returns it again, the request is cancelled. A returned request can't be withdrawn."
- Organisation fields shown as a read-only summary line.
- Editable: Hardware type, Quantity, Requested for, Description, Delivery address, Needed by, Justification. Changed fields get a primary outline and the helper "Changed from …" or "Changed · answers the HOD's comment".
- Side panel **Changes since round 1**: each changed field with old → new value (estimated cost included). Long text shows "Rewritten".
- Note: "The resubmitted request goes straight back to Daniel Lim."
- Action: **Resubmit to HOD**. This completes the Opus revision task (call C) through its off-platform task callback (`specs/03-spec-reviseServiceRequestR1.md`); the SR moves only once Opus accepts. **No AI re-check.** Status becomes `WITH_HOD` with `revisionRound` 1.
- **Resubmit to HOD** is enabled only while the Opus revision task is open (`opustask:{requestId}`); otherwise R4 shows "Opus hasn't opened the revision task yet. Refresh in a moment."

### H1 · Approvals inbox

- Header: "N service requests and N PO revisions are waiting for you."
- Tabs: Service requests · PO revisions.
- Service request table: Request (id, item × qty) · Requester (name, department) · Estimate · AI agent check (chip: "No issues", "N notes", or "Revision · not re-checked") · Round ("1 of 2", "2 of 2 · final") · Received.
- PO revisions tab: PO id, item, sent by, comment preview, received.
- Footer note: "A request you return goes back to the requester once. If you return it a second time it's cancelled."

### H2 · Review request with AI suggestion

- Title "SR-1046 · Wireless headset × 8", chip "Round 1 of 2" (or "Round 2 of 2 · final").
- **Request** panel: the same read-only fields as R3.
- **AI agent suggestion** panel (tertiary colour):
  - **Round 1** (`specs/02-spec-approveServiceRequestR1.md` 5.2): the AI verdict sent with the Opus task, as a
    chip ("AI: Passed", "AI suggests: Return", or "No suggestion"), the AI agent's comment (`aiComment`),
    and "AI review did not complete" when `aiReviewStatus` is false. The items below apply to SRs reviewed
    before spec 02.
  - completeness result ("All 11 fields are complete.")
  - checks that passed (cost centre matches department; the approver is the requester's HOD)
  - notes, e.g. price compared with recent purchases, overlap with earlier requests
  - a suggestion sentence
  - the footer "This is a suggestion. You make the decision."
  - In round 2, the panel says the revision wasn't re-checked and shows the round-1 result.
- **Your decision**:
  - **Comment to requester**. Required when returning.
  - Hint: "Returning sends it to [requester] for one revision." In round 2: "Returning it again cancels the request."
  - Buttons: **Return to requester** (in round 2, labelled **Return and cancel**) and **Approve**.
- Decisions complete the Opus HOD task through the off-platform task's callback (call B; round 1
  spec 02, round 2 `specs/04-spec-approveServiceRequestR2.md`), so the SR moves only once Opus accepts.
- In both rounds the buttons show only while the Opus task for that round is open
  (`opustask:{requestId}` exists with the SR's `revisionRound`); otherwise H2 says Opus hasn't opened
  the approval task yet.

### H3 · Revise PO

- Title "Revise PO-DEMO-0041 · USB-C docking station × 6", chip "Revision requested".
- IT Procurement's comment, with name and time.
- **PO details** (read-only, with the note "Set by IT Procurement. You can't change these."): Vendor, Item, Quantity, Unit price, Total (excl. SST), Account assignment, Material code, Request.
- **Your revision**, editable: **Delivery address**, **Needed by**, **Justification**, and **Comment to IT Procurement**.
- Note: "IT Procurement then approves or cancels the PO."
- Action: **Send to IT Procurement** (call H: completes the off-platform task "Purchase Order Revision" through its callback, `specs/08-spec-revisePurchaseOrder.md`). Status becomes `PO_SECOND_REVIEW` once Opus accepts.
- The fields and the button show only while the Opus revision task is open (`opustask:{requestId}`); otherwise H3 says "Opus hasn't opened the PO revision yet. Refresh in a moment."

### P1 · Work queue

- Count cards: Select vendors · Waiting for quotes · Scores ready (choose vendor) · PO to review.
- Table: Request (id, item × qty) · Requester · Stage (e.g. "Waiting for quotes · 2 of 3", "PO drafted by AI · first review", "Back from HOD · second review") · Since / due · Action (Select vendors, Track RFQ, Choose vendor, Review PO).

### P2 · Select vendors for RFQ

- Request summary: item × qty, placeholder price, requester and department, "Approved by Daniel Lim, 15 Dec", needed-by date, description.
- **Registered vendors · [category]**, listed in priority order (Section 9.3). Columns: Send (checkbox) · Priority · Vendor (name, email) · Average reply · Last quote. The first three are ticked by default.
- Note: "Only registered vendors are listed. Adding a new vendor is outside this demo."
- **RFQ email** panel:
  - **Quote deadline**: default 3 days from now at 17:00 MYT, editable. Kept in the portal; not sent to Opus.
  - Reminder line: "Opus sends a reminder on [deadline − 1 day], 09:00 MYT to vendors who haven't replied."
  - "To: N vendors, one email each", then an editable **Email draft** (rich text: bold, italic, underline, bulleted and numbered lists; reset to the draft). It starts with the `emailDraft` Opus sent with the vendor-selection task: subject line `Subject: [SR-1047] RFQ – 14-inch laptop × 1`, then what to quote (unit price and currency, quote validity, stock available, delivery lead time, warranty and full specification) and "Keep the subject line when you reply." With no Opus draft, the portal's standard draft (same template) is filled in. The HTML is sanitised before display and before sending (`specs/05-spec-selectVendorsForRfq.md` section 5.2).
- `RFQ_DRAFTING`, or no open task yet: the screen shows "Opus is drafting the RFQ email. Refresh in a moment." and no editor or Send button.
- Action: **Send RFQ to N vendors** (call D, the task's callback). Once Opus accepts, the RFQ is created and the status becomes `WAITING_FOR_QUOTES`.

"Average reply" and "Last quote" come from RFQ history stored in Redis. They show "—" until there is history.

### P3 · RFQ tracker

- Title "RFQ · SR-1042 · 27-inch monitor × 5". Button **Close RFQ now and score** (call E), with a confirmation dialog.
- Summary cards: Replies "2 of 3" · Quote deadline with time left · Next reminder (time, "Opus Scheduler, to N vendors").
- Table: Vendor (name, email) · Status (Quote received / Waiting) · Received · Quotation (attachment name, number of options) · Reminders (sent count or "1 scheduled").
- Note: "When the deadline passes, or all vendors have replied, the AI agent reads every quotation and scores it. You'll find the scores in Quotations."
- Updates from `QUOTE_RECEIVED` and `REMINDER_SENT` events.

### P4 · Quotation scoring and vendor selection

- Title "Quotations · SR-1037 · 27-inch monitor × 3". Sub-line: placeholder price, needed-by date, "3 vendors replied · 4 options", scored time.
- Explanation: "Scored by the AI agent as a weighted match against the agreed criteria. **The score is not a recommendation; you choose the vendor.**" plus the weights line.
- **Default sort is by vendor name, not by score**, so the screen doesn't steer the choice. Any column can be sorted.
- Table, one row per quoted option: Pick (radio) · Vendor · option · Unit price · vs placeholder (%) · Lead time · Warranty · Valid until · Stock · Score (%) · Flags.
- **Flags** are facts only: "Over placeholder", "Arrives after [needed-by]", "Quote expires before needed-by", "Not enough stock", "Received after reminder".
- **Score breakdown** panel for the selected row: each criterion's score out of 100, with its weight, and a link to open the original quote file.
- **Your choice** panel: vendor · option · qty × unit price = total. No reason is asked (`specs/06-spec-selectVendorForPurchaseOrder.md`); after the choice it shows "Chosen by {name}, {time}".
- Note: "The AI agent drafts the PO next."
- Action: **Confirm vendor** (call F). Status becomes `PO_DRAFTING`.

**Scoring weights (default):**

| Criterion | Weight |
|---|---|
| Price | 40 |
| Lead time | 20 |
| Spec fit | 15 |
| Warranty | 10 |
| Vendor priority | 10 |
| Terms | 5 |

### P5 · Review PO

- Title "PO-DEMO-0042 · SR-1037", chips "Drafted by the AI agent" and "First review" or "Second review".
- Editable PO fields:

| Field | Example |
|---|---|
| PO type | ZIT |
| Company code (read-only: from the company reference data, by the request's company) | GB01 |
| Purchasing group | 002 |
| Supplier | Northwind Tech Supplies · V-100234 |
| Plant | KL01 |
| Account assignment | Cost centre (unit price < RM 1,000) or Asset (≥ RM 1,000) |
| Cost centre (read-only: from the request) | IT-1100 |
| Material code | MON-27-STD |
| Quantity | 3 |
| Unit price (RM) | 845.00 |
| Item details | Dell P2725H 27-inch IPS monitor, height-adjustable stand, 3-year warranty |
| Delivery address | Head office, Level 5, IT Infrastructure team |
| Needed by | 30 Dec 2026 |

- Attached quotation file.
- **PO total** card: qty × unit price, SST 8%, total.
- **How the AI agent filled this** (tertiary colour): source (SR and chosen quote), plus checks such as "Price and quantity match the quote", "Quote valid until …", "Cost centre: unit price under RM 1,000", "Material code matched from '27-inch monitor'".
- **First review** (`specs/07-spec-approvePurchaseOrder.md`):
  - Comment (required if sending to the HOD, optional when approving).
  - Buttons: **Send to HOD for revision** and **Approve PO**, only while the Opus first-review task is open (`opustask:{requestId}`); otherwise P5 says "Opus hasn't opened the PO review yet. Refresh in a moment."
  - There is no reject button.
  - Call G (completes the off-platform task through its callback).
- **Second review** (after the HOD, `specs/09-spec-approvePurchaseOrderR2.md`):
  - Shows the HOD's revision and comment, with changed fields marked.
  - Comment (required if cancelling, optional when approving).
  - Buttons: **Cancel PO** (confirmation required) and **Approve PO**, only while the Opus second-review task is open (`opustask:{requestId}`); otherwise P5 says "Opus hasn't opened the PO second review yet. Refresh in a moment."
  - Call I (completes the off-platform task through its callback). Cancel discards any field edits.
- On approve, the status becomes `COMPLETED` and the portal generates the PDF (P6).

### P6 · PO PDF preview

- A4-style page:
  - Header: "Purchase order", PO type, purchasing group, PO number, date
  - Supplier block (name, vendor id, email)
  - Bill to (company and cost centre from the request, company code from the company reference data; not the drafted PO's values; no plant) and Deliver to (address, needed by)
  - Line table: # · Item (material code, details) · Qty · Unit price · Amount
  - Totals: subtotal, SST 8%, total
  - References: SR, quotation number and validity, account assignment
  - Approved by: name, role, time
  - Footer: "Generated by the IT Procurement Request Portal demo. Not a real purchase order."
- Side panel: Summary (request, vendor, total) and History (approved, drafted by AI, vendor chosen).
- **Download PDF** button. The portal backend generates the PDF from stored PO data.

## 8. Business rules

1. **One item per request.** A request that needs several item types is raised as several SRs.
2. **Estimated cost** = quantity × the hardware type's placeholder unit price. It is indicative only; the PO always uses the quoted price.
3. **HOD rounds:**
   - Round 1 Return → `RETURNED`; the requester revises once.
   - Round 2 Return → `CANCELLED`.
   - A comment is required for every return.
4. **No withdrawal** of a submitted or returned request.
5. **No AI re-check** of a resubmitted request. The HOD sees "Revision · not re-checked".
6. **Only registered vendors** can receive an RFQ. The RFQ email is drafted by Opus; IT Procurement may edit it before sending, and it must not carry prices, budgets or internal comments (`specs/05-spec-selectVendorsForRfq.md`).
7. **The AI never recommends a vendor.** It shows scores, a breakdown and factual flags only. The default sort is by vendor name.
8. *(Removed by `specs/06-spec-selectVendorForPurchaseOrder.md`: choosing a vendor no longer needs a reason.)*
9. **PO first review:** IT Procurement either approves (with any edits) or sends it to the HOD. It can't reject.
10. **HOD on a PO** may change only Delivery address, Needed by and Justification, and add a comment. It may not change vendor, item, quantity, price, codes or account assignment.
11. **PO second review:** approve or cancel. A comment is required to cancel.
12. **Account assignment:** unit price ≥ RM 1,000 → Asset; below → Cost centre. The Finance asset-number step is out of scope.
13. **SST** is 8% of the subtotal.
14. **No notifications.** Users see their items on their dashboards.
15. **Every status change** writes an activity entry: actor, time in MYT, and comment where given.

## 9. Data model (Upstash Redis)

Redis is used because this is a demo: there are only dozens of records, nothing to migrate, and nothing to run. Each record is stored as **one JSON value** under its own key. Small Redis sets and sorted sets act as indexes. With this little data, the API may load a role's records and filter, count and sort them in code, which keeps the index set small.

### 9.1 Keys

| Key | Redis type | Content |
|---|---|---|
| `sr:{requestId}` | String (JSON) | One service request (9.2) |
| `sr:all` | Sorted set | All request ids, scored by `submittedAt` (epoch ms); drafts by `createdAt` |
| `sr:by-requester:{email}` | Set | Request ids raised by that requester |
| `sr:by-hod:{email}` | Set | Request ids for that HOD |
| `sr:{requestId}:activity` | List (JSON items) | Activity entries, newest first (`LPUSH`) |
| `rfq:{rfqId}` | String (JSON) | RFQ header |
| `rfq:{rfqId}:vendors` | Hash | `vendorId` → RFQ vendor JSON |
| `rfq:{rfqId}:options` | Hash | `optionId` → scored quote option JSON |
| `sr:{requestId}:rfq` | String | Current `rfqId` for the request |
| `choice:{requestId}` | String (JSON) | IT Procurement's vendor choice |
| `po:{poId}` | String (JSON) | Purchase order |
| `sr:{requestId}:po` | String | `poId` for the request |
| `ref:hardware` | Hash | `hardwareType` → hardware catalogue JSON |
| `ref:vendors` | Hash | `vendorId` → vendor JSON |
| `ref:vendor-category:{category}` | Sorted set | `vendorId` scored by priority (1 = first) |
| `ref:company` | Hash | `companyName` → company reference JSON |
| `ref:people` | Hash | `email` → person JSON (name, role, department, HOD) |
| `seq:sr`, `seq:po`, `seq:rfq` | String (counter) | `INCR` for new ids (`SR-1050`, `PO-DEMO-0043`) |
| `evt:{eventId}` | String, `SET NX` with 7-day TTL | Marks an Opus event as processed, for idempotency |
| `opustask:{requestId}` | String (JSON) | The SR's open Opus off-platform task: `executionId`, callback URL, token and token header, and the SR JSON as received. Deleted when the task is completed. Server-side only; never sent to the browser (`specs/02-spec-approveServiceRequestR1.md` 3.5) |

**Rules:**

- Every write that changes status also pushes an activity entry. Both are done in one `MULTI` transaction.
- All keys use the prefix `ipp:` (for example `ipp:sr:SR-1042`), so the demo can share a Redis database with other projects.
- **Reset** deletes only keys with that prefix (`SCAN` + `DEL`; never `FLUSHDB`) and loads the seed data again.

### 9.2 ServiceRequest (JSON value of `sr:{requestId}`)

| Field | Type | Notes |
|---|---|---|
| requestId | string | `SR-1042` |
| status | enum | Section 5.1 |
| revisionRound | int | 0 or 1 |
| requesterName, requesterEmail | string | |
| country, businessUnit, companyName, departmentName, costCentre | string | |
| requestType | string | |
| hardwareType | string | From the hardware catalogue |
| placeholderUnitPrice | decimal | From the hardware catalogue |
| currency | string | `MYR` |
| quantity | int | |
| estimatedTotal | decimal | Calculated |
| requestedFor | string | Comma-separated emails |
| description | string | Optional; `""` when empty |
| deliveryAddress | string | |
| neededBy | date | |
| hodName, hodEmail | string | |
| justification | string | |
| submittedAt | datetime | ISO 8601 with `+08:00` |
| aiFieldsChecked, aiIssueCount | int | From the AI review |
| aiNotes | string | Newline-separated |
| aiSuggestion | string | |
| opusCaseId | string | Opus workflow run id |
| openTaskId, openTaskType | string | The Opus task waiting for a person, if any |

### 9.3 Other records (JSON values)

| Record | Fields |
|---|---|
| Activity | requestId, at, actorName, actorType (`PERSON`, `OPUS`, `OPUS_SCHEDULER`, `AI_AGENT`), action, comment |
| HardwareCatalogue | hardwareType, category, placeholderUnitPrice, materialCode |
| Vendor | vendorId (SAP vendor number), vendorName, vendorEmail, registered |
| VendorCategory | category, vendorId, priority |
| Rfq | rfqId, requestId, quoteDeadline, reminderAt, sentAt, closedAt, closeReason (`DEADLINE`, `ALL_REPLIED`, `MANUAL`) |
| RfqVendor | rfqId, vendorId, status (`WAITING`, `RECEIVED`), receivedAt, attachmentName, optionCount, remindersSent |
| QuoteOption | optionId, rfqId, vendorId, optionLabel, model, unitPrice, leadTimeDays, warrantyYears, validUntil, stock, score, scorePrice, scoreLeadTime, scoreSpecFit, scoreWarranty, scoreVendorPriority, scoreTerms, flags |
| VendorChoice | requestId, optionId, chosenBy, chosenAt |
| PurchaseOrder | poId, requestId, status, poType, companyCode, purchasingGroup, vendorId, plant, accountAssignment, costCentre, materialCode, quantity, unitPrice, itemDetails, deliveryAddress, neededBy, subtotal, sst, total, quotationRef, quotationValidUntil, approvedBy, approvedAt, pdfPath |
| CompanyReference | companyName, businessUnit, companyCode, defaultPlant |

### 9.4 Vendor list for RFQ

The vendor list on P2 is built as hardware type → `category` from `ref:hardware` → `ref:vendor-category:{category}` in priority order → vendor details from `ref:vendors`. For the demo, these are seed data. In production, vendor details would come from the SAP S/4HANA vendor master, and the priority list from IT Procurement (source to be confirmed).

## 10. Integration with Opus

### 10.1 Conventions

- **Flat JSON:** a single object with no nested objects. Lists are comma-separated strings.
- Timestamps are ISO 8601 with `+08:00`. Money is a number. Currency is a separate field.
- **Portal → Opus:**
  - start a workflow through its API trigger, or complete a task through Opus's callback endpoint;
  - exact URLs and authentication to be confirmed with the Opus team;
  - each call includes `requestId` and, for tasks, `opusTaskId`.
- **Opus → portal:**
  - Opus's External Service node calls `POST /api/opus/events` with an `eventType`;
  - an Opus off-platform task calls `POST /api/opus/tasks?taskType=…` with its dispatch, and the portal
    completes it through the task's callback (`specs/02-spec-approveServiceRequestR1.md`);
  - the portal checks a shared API key;
  - `eventId` makes the calls idempotent.
- Empty optional values are sent as `""`, never left out.

### 10.2 Portal → Opus calls

| Call | When | Opus side |
|---|---|---|
| A | Submit request (R1) | Initiate an Opus case, then execute it (see `specs/01-spec-newSR.md`) |
| B | HOD decision on SR (H2) | Complete the off-platform task through its callback: round 1 `specs/02-spec-approveServiceRequestR1.md`, round 2 `specs/04-spec-approveServiceRequestR2.md` |
| C | Requester resubmits (R4) | Complete the off-platform task "Procurement Request Input Revision" through its callback (see `specs/03-spec-reviseServiceRequestR1.md`) |
| D | Send RFQ (P2) | Complete the off-platform task "Select Vendors For RFQ" through its callback (see `specs/05-spec-selectVendorsForRfq.md`) |
| E | Close RFQ now (P3) | Close RFQ and start scoring |
| F | Confirm vendor (P4) | Complete the off-platform task "Select Vendor for Purchase Order" through its callback (see `specs/06-spec-selectVendorForPurchaseOrder.md`) |
| G | PO first review (P5) | Complete the off-platform task "Approve Purchase Order" through its callback (see `specs/07-spec-approvePurchaseOrder.md`) |
| H | HOD sends PO revision (H3) | Complete the off-platform task "Purchase Order Revision" through its callback (see `specs/08-spec-revisePurchaseOrder.md`) |
| I | PO second review (P5) | Complete the off-platform task "Approve Purchase Order - Round 2" through its callback (see `specs/09-spec-approvePurchaseOrderR2.md`) |

**A · Submit request**

```json
{
  "requestId": "SR-1042",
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
  "requestedFor": "aisyah.rahman@company.example, wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example, hafiz.ismail@company.example",
  "description": "Monitors should have a height-adjustable stand and a USB-C input, to work with the team's existing laptop docks.",
  "deliveryAddress": "Head office, Level 5, IT Infrastructure team",
  "neededBy": "2026-12-30",
  "hodName": "Daniel Lim",
  "hodEmail": "daniel.lim@company.example",
  "justification": "The infrastructure team is moving to dual-screen workstations for monitoring dashboards. Five engineers currently share two older 22-inch screens."
}
```

**B · HOD decision on SR** (`decision`: `APPROVE` or `RETURN`; a `RETURN` with `revisionRound` 1 cancels the SR)

**Round 1** (`specs/02-spec-approveServiceRequestR1.md` section 6): `POST {callback.url}` with the
callback token header, body `{ "output_data": { "workflow_output_smtuumcbw": "<JSON string>" }, "status": "success" }`.
The JSON string is the SR JSON exactly as Opus sent it, plus `hodReviewStatus` (true = approved) and
`commentToRequestorR1`. This is not flat JSON: it follows the Opus off-platform task callback format.

**Round 2** (`specs/04-spec-approveServiceRequestR2.md` section 6): `POST {callback.url}` with the
callback token header, body `{ "output_data": { "workflow_output_13g3m8h3q": "<JSON string>" }, "status": "success" }`.
The JSON string is the revised SR JSON exactly as Opus sent it (round-1 keys `hodReviewStatus` and
`commentToRequestorR1` unchanged), plus `hodReviewStatusR2` (true = approved, false = cancelled) and
`commentToRequestorR2` (`""` if none). The workflow's round-2 router reads `hodReviewStatusR2`. On a
round-2 return the portal sets `CANCELLED` itself once Opus accepts; Opus sends no `CASE_ENDED`.

**C · Requester resubmits** (all editable fields are sent, changed or not)

Since spec 03: `POST {callback.url}` with the callback token header, body
`{ "output_data": { "workflow_output_vh2sl0zm6": "<JSON string>" }, "status": "success" }`. The JSON
string is the HOD round-1 Response JSON Opus sent (round-1 keys kept), with the revised fields,
`status` `RESUBMITTED`, `revisionRound` 1, `changedFields` and `resubmittedAt`. The flat payload
below is the pre-spec-03 placeholder call, kept for reference:

```json
{
  "opusTaskId": "task-81c2",
  "taskType": "REQUESTER_REVISION",
  "requestId": "SR-1031",
  "revisionRound": 1,
  "hardwareType": "Wireless mouse",
  "placeholderUnitPrice": 60.00,
  "quantity": 6,
  "estimatedTotal": 360.00,
  "requestedFor": "aisyah.rahman@company.example, wei.tan@company.example, arjun.menon@company.example, mei.ling@company.example, hafiz.ismail@company.example, nurul.huda@company.example",
  "description": "Ergonomic, right-handed. A silent click is preferred for the open office.",
  "deliveryAddress": "Head office, Level 5, IT Infrastructure team",
  "neededBy": "2027-01-09",
  "justification": "One wireless mouse for each of the 6 team members. The current wired mice cannot reach the new sit-stand desks. I've removed the 4 spares from the original request.",
  "changedFields": "quantity, estimatedTotal, justification",
  "resubmittedAt": "2026-12-15T07:55:00+08:00"
}
```

**D · Send RFQ** (`specs/05-spec-selectVendorsForRfq.md` section 6): `POST {callback.url}` with the
task's token header. "Response JSON" (`workflow_output_4yrcn1ys3`) is the SR JSON exactly as Opus sent it
(see `samples/spec05`), with `emailDraft` set to the email as sent (edited or not) and a `vendors` array
appended. This is not flat: `vendors` is an array of objects inside the `json_string`.

```json
{
  "output_data": {
    "workflow_output_4yrcn1ys3": "{\"requestId\":\"SR-1047\", … ,\"emailDraft\":\"<p><strong>Subject: [SR-1047] RFQ – 14-inch laptop × 1</strong></p>…\",\"category\":\"Laptops\",\"vendors\":[{\"vendorId\":\"V-100478\",\"vendorName\":\"Kinta IT Solutions\",\"vendorEmail\":\"rfq@kinta.example\"},{\"vendorId\":\"V-100234\",\"vendorName\":\"Northwind Tech Supplies\",\"vendorEmail\":\"sales@northwind.example\"}]}"
  },
  "status": "success"
}
```

**E · Close RFQ now**

```json
{
  "action": "CLOSE_RFQ",
  "requestId": "SR-1042",
  "rfqId": "RFQ-1042-1",
  "closedBy": "Priya Nair",
  "closedAt": "2026-12-16T14:00:00+08:00"
}
```

**F · Confirm vendor** (callback of the "Select Vendor for Purchase Order" task, output
`workflow_output_knuuy8ufm`; the input JSON with `options` replaced by the chosen `selectedOption`, see
`specs/06-spec-selectVendorForPurchaseOrder.md` section 6)

```json
{
  "output_data": {
    "workflow_output_knuuy8ufm": "{\"requestId\":\"SR-1037\",\"rfqId\":\"RFQ-1037-1\",\"scoredAt\":\"2026-12-15T08:00:00+08:00\",\"selectedOption\":{\"optionId\":\"OPT-1037-4\",\"vendorId\":\"V-100234\",\"vendorName\":\"Northwind Tech Supplies\", … }}"
  },
  "status": "success"
}
```

**G · PO first review** (callback of the "Approve Purchase Order" task, output `workflow_output_rownq3vj2`;
the input JSON with a `review` object inserted and the decision applied to `purchaseOrder`, see
`specs/07-spec-approvePurchaseOrder.md` section 6)

```json
{
  "output_data": {
    "workflow_output_rownq3vj2": "{\"requestId\":\"SR-1037\",\"review\":{\"round\":\"FIRST\",\"decision\":\"APPROVE\",\"comment\":\"\",\"reviewedBy\":{\"name\":\"Priya Nair\", … },\"reviewedAt\":\"2026-12-15T12:10:00+08:00\",\"editedFields\":[]},\"purchaseOrder\":{\"poId\":\"PO-DEMO-0042\", … ,\"status\":\"APPROVED\", … }}"
  },
  "status": "success"
}
```

**H · HOD sends PO revision** (callback of the "Purchase Order Revision" task, output
`workflow_output_nj1t6dsu5`; the input JSON (the first review's Response JSON) with a `revision` object
inserted after `review` and the revision applied to `purchaseOrder`, see
`specs/08-spec-revisePurchaseOrder.md` section 6)

```json
{
  "output_data": {
    "workflow_output_nj1t6dsu5": "{\"requestId\":\"SR-1036\",\"review\":{\"round\":\"FIRST\",\"decision\":\"SEND_TO_HOD\", … },\"revision\":{\"round\":\"HOD_REVISION\",\"decision\":\"SUBMIT_REVISION\",\"comment\":\"Confirmed: deliver to Site Office B.\",\"revisedBy\":{\"name\":\"Daniel Lim\", … },\"revisedAt\":\"2026-12-15T11:40:00+08:00\",\"editedFields\":[{\"field\":\"deliveryAddress\",\"before\":\"Head office, Level 5\",\"after\":\"Site Office B, Level 2\"}]},\"purchaseOrder\":{\"poId\":\"PO-DEMO-0041\", … ,\"status\":\"SECOND_REVIEW\", … }}"
  },
  "status": "success"
}
```

**I · PO second review** (callback of the "Approve Purchase Order - Round 2" task, output
`workflow_output_hbgcefghl`; the input JSON (the revision's Response JSON) with a `secondReview` object
inserted after `revision` and the decision applied to `purchaseOrder`: `APPROVE` sets `status APPROVED`,
`approvedBy`, `approvedAt`, `pdfPath` and any edits; `CANCEL` sets `status CANCELLED` and `cancelComment`.
See `specs/09-spec-approvePurchaseOrderR2.md` section 6)

```json
{
  "output_data": {
    "workflow_output_hbgcefghl": "{\"requestId\":\"SR-1036\",\"review\":{ … },\"revision\":{ … },\"secondReview\":{\"round\":\"SECOND\",\"decision\":\"CANCEL\",\"comment\":\"The team will reuse the docks from Site Office A instead.\",\"reviewedBy\":{\"name\":\"Priya Nair\", … },\"reviewedAt\":\"2026-12-15T14:30:00+08:00\",\"editedFields\":[]},\"purchaseOrder\":{\"poId\":\"PO-DEMO-0041\", … ,\"status\":\"CANCELLED\", … ,\"cancelComment\":\"The team will reuse the docks from Site Office A instead.\", … }}"
  },
  "status": "success"
}
```

### 10.3 Opus → portal events (`POST /api/opus/events`)

**HOD approval is not an event.** For round 1 Opus calls `POST /api/opus/tasks?taskType=WITH_HOD_R1`
with its off-platform task dispatch, which carries the AI result (`aiReviewStatus`, `aiDecision`,
`aiComment`) and moves the SR from `AI_REVIEW` to `WITH_HOD` (`specs/02-spec-approveServiceRequestR1.md`
section 3). For round 2 it calls `POST /api/opus/tasks?taskType=WITH_HOD_R2` after the resubmit
(`specs/04-spec-approveServiceRequestR2.md` section 3). `TASK_CREATED (HOD_SR_REVIEW)` is rejected with
409 for every round, because the SR would have no Opus task to complete. `AI_REVIEW_COMPLETED` is still
accepted (it only stores AI fields) but no longer used by the round-1 flow.

**The requester revision is not an event either.** After a round-1 return, Opus calls
`POST /api/opus/tasks?taskType=RETURNED_R1` (`specs/03-spec-reviseServiceRequestR1.md` section 3), and
`TASK_CREATED (REQUESTER_REVISION)` is rejected with 409.

**Vendor selection is not an event either.** After the HOD approves (either round), the SR waits in
`RFQ_DRAFTING` while the Email RFQ Generator drafts the email; Opus then calls
`POST /api/opus/tasks?taskType=SELECT_VENDORS` (`specs/05-spec-selectVendorsForRfq.md` section 3), which
moves the SR to `SELECT_VENDORS`. `TASK_CREATED (VENDOR_SELECTION)` is rejected with 409.

**The scores and the vendor choice are not events either.** When the RFQ closes and "Assess Vendor
Quotations" has scored the options, Opus calls `POST /api/opus/tasks?taskType=SCORES_READY` with every
scored option (`specs/06-spec-selectVendorForPurchaseOrder.md` section 3), which stores the options and
moves the SR to `SCORES_READY`. `QUOTE_OPTION_SCORED` and `TASK_CREATED (VENDOR_CHOICE)` are rejected
with 409.

**The drafted PO and its first review are not events either.** When "Create Purchase Order" has drafted
the PO, Opus calls `POST /api/opus/tasks?taskType=PO_FIRST_REVIEW` with it
(`specs/07-spec-approvePurchaseOrder.md` section 3), which stores the PO and moves the SR to
`PO_FIRST_REVIEW`. `PO_DRAFTED` and `TASK_CREATED (PO_FIRST_REVIEW)` are rejected with 409.

**The HOD's PO revision is not an event either.** When IT Procurement sends the PO to the HOD, Opus calls
`POST /api/opus/tasks?taskType=PO_WITH_HOD` with the first review's Response JSON
(`specs/08-spec-revisePurchaseOrder.md` section 3), which opens H3 for the HOD.
`TASK_CREATED (PO_HOD_REVISION)` is rejected with 409.

**The PO second review is not an event either.** When the HOD sends the revision, Opus calls
`POST /api/opus/tasks?taskType=PO_SECOND_REVIEW` with the revision's Response JSON
(`specs/09-spec-approvePurchaseOrderR2.md` section 3), which opens the second review on P5.
`TASK_CREATED (PO_SECOND_REVIEW)` is rejected with 409, so since spec 09 no task type is accepted as
`TASK_CREATED`.

| eventType | Sent when | Portal effect |
|---|---|---|
| `AI_REVIEW_COMPLETED` | AI agent finishes checking the SR (not used since spec 02) | Store AI result; activity entry |
| `TASK_CREATED` | Opus waits for a person (no task type accepted since spec 09: every human step is an off-platform task) | Store `opusTaskId` and `taskType`; set status; item appears in that person's pending list |
| `RFQ_SENT` | RFQ emails sent | Status `WAITING_FOR_QUOTES` (already set on the call D callback since spec 05); activity |
| `QUOTE_RECEIVED` | A vendor reply is read from the mailbox | Update RFQ tracker |
| `REMINDER_SENT` | Scheduler sends a reminder | Update RFQ tracker; activity |
| `RFQ_CLOSED` | Deadline passed, all replied, or closed by hand | Status `SCORING` |
| `QUOTE_OPTION_SCORED` | One per quoted option (not accepted since spec 06: the options arrive in the `SCORES_READY` task) | Add a row to P4 |
| `PO_DRAFTED` | AI agent drafts the PO (not accepted since spec 07: the PO arrives in the `PO_FIRST_REVIEW` task) | Create PO record |
| `CASE_ENDED` | Workflow ends (completed or cancelled) | Final status; activity |

`TASK_CREATED` sets the status for each task type:

| taskType | Status |
|---|---|
| `HOD_SR_REVIEW` | `WITH_HOD` (not accepted since spec 04: both rounds arrive as off-platform tasks, `WITH_HOD_R1` / `WITH_HOD_R2`) |
| `REQUESTER_REVISION` | `RETURNED` (not accepted since spec 03: it arrives as the `RETURNED_R1` off-platform task) |
| `VENDOR_SELECTION` | `SELECT_VENDORS` (not accepted since spec 05: it arrives as the `SELECT_VENDORS` off-platform task) |
| `VENDOR_CHOICE` | `SCORES_READY` (not accepted since spec 06: it arrives as the `SCORES_READY` off-platform task) |
| `PO_FIRST_REVIEW` | `PO_FIRST_REVIEW` (not accepted since spec 07: it arrives as the `PO_FIRST_REVIEW` off-platform task) |
| `PO_HOD_REVISION` | `PO_WITH_HOD` (not accepted since spec 08: it arrives as the `PO_WITH_HOD` off-platform task) |
| `PO_SECOND_REVIEW` | `PO_SECOND_REVIEW` (not accepted since spec 09: it arrives as the `PO_SECOND_REVIEW` off-platform task) |

**AI_REVIEW_COMPLETED**

```json
{
  "eventId": "evt-0001",
  "eventType": "AI_REVIEW_COMPLETED",
  "requestId": "SR-1046",
  "occurredAt": "2026-12-15T08:10:00+08:00",
  "aiFieldsChecked": 11,
  "aiFieldsComplete": true,
  "aiIssueCount": 2,
  "aiChecksPassed": "Cost centre IT-1300 matches the IT Service Desk.\nYou are the requester's HOD.",
  "aiNotes": "Price: the RM 300 placeholder is about 25% above the current average for this item (about RM 240).\nQuantity: 2 of the 8 agents received headsets in September (SR-0987).",
  "aiSuggestion": "Approve for 6 headsets, or return the request and ask why all 8 agents need new ones."
}
```

**TASK_CREATED**

```json
{
  "eventId": "evt-0002",
  "eventType": "TASK_CREATED",
  "requestId": "SR-1046",
  "occurredAt": "2026-12-15T08:10:05+08:00",
  "opusTaskId": "task-7f3a",
  "taskType": "HOD_SR_REVIEW",
  "assigneeName": "Daniel Lim",
  "assigneeEmail": "daniel.lim@company.example",
  "revisionRound": 0
}
```

**QUOTE_RECEIVED**

```json
{
  "eventId": "evt-0103",
  "eventType": "QUOTE_RECEIVED",
  "requestId": "SR-1042",
  "rfqId": "RFQ-1042-1",
  "occurredAt": "2026-12-15T11:02:00+08:00",
  "vendorId": "V-100311",
  "vendorName": "Meridian Computer Sdn Bhd",
  "vendorEmail": "quotes@meridian.example",
  "attachmentName": "Meridian-SR1042.xlsx",
  "attachmentUrl": "https://opus.example/files/abc123",
  "optionCount": 2,
  "afterReminder": false
}
```

**REMINDER_SENT**

```json
{
  "eventId": "evt-0110",
  "eventType": "REMINDER_SENT",
  "requestId": "SR-1040",
  "rfqId": "RFQ-1040-1",
  "occurredAt": "2026-12-15T09:00:00+08:00",
  "vendorIds": "V-100234, V-100311, V-100478",
  "vendorNames": "Northwind Tech Supplies, Meridian Computer Sdn Bhd, Kinta IT Solutions"
}
```

**RFQ_CLOSED**

```json
{
  "eventId": "evt-0120",
  "eventType": "RFQ_CLOSED",
  "requestId": "SR-1037",
  "rfqId": "RFQ-1037-1",
  "occurredAt": "2026-12-15T07:58:00+08:00",
  "closeReason": "DEADLINE",
  "vendorsInvited": 3,
  "vendorsReplied": 3,
  "optionCount": 4
}
```

**QUOTE_OPTION_SCORED** (not accepted since spec 06; kept for reference: the option fields are the same in the `SCORES_READY` task's `options`)

```json
{
  "eventId": "evt-0131",
  "eventType": "QUOTE_OPTION_SCORED",
  "requestId": "SR-1037",
  "rfqId": "RFQ-1037-1",
  "occurredAt": "2026-12-15T08:00:00+08:00",
  "optionId": "OPT-1037-4",
  "optionNumber": 4,
  "optionTotal": 4,
  "vendorId": "V-100234",
  "vendorName": "Northwind Tech Supplies",
  "optionLabel": "",
  "model": "Dell P2725H",
  "specification": "27-inch IPS, 2560 × 1440, USB-C 90 W, height-adjustable stand",
  "unitPrice": 845.00,
  "currency": "MYR",
  "vsPlaceholderPercent": -6,
  "leadTimeDays": 5,
  "warrantyYears": 3,
  "validUntil": "2026-12-30",
  "stock": 12,
  "quotationRef": "Q-NW-4471",
  "attachmentName": "Q-NW-4471.pdf",
  "score": 86,
  "scorePrice": 92,
  "scoreLeadTime": 90,
  "scoreSpecFit": 80,
  "scoreWarranty": 100,
  "scoreVendorPriority": 100,
  "scoreTerms": 60,
  "flags": ""
}
```

**PO_DRAFTED** (not accepted since spec 07; kept for reference: the PO fields are the same in the `PO_FIRST_REVIEW` task's `purchaseOrder`)

```json
{
  "eventId": "evt-0140",
  "eventType": "PO_DRAFTED",
  "requestId": "SR-1037",
  "occurredAt": "2026-12-15T09:58:00+08:00",
  "poId": "PO-DEMO-0042",
  "poType": "ZIT",
  "companyCode": "GB01",
  "purchasingGroup": "002",
  "vendorId": "V-100234",
  "vendorName": "Northwind Tech Supplies",
  "vendorEmail": "sales@northwind.example",
  "plant": "KL01",
  "accountAssignment": "COST_CENTRE",
  "costCentre": "IT-1100",
  "materialCode": "MON-27-STD",
  "quantity": 3,
  "unitPrice": 845.00,
  "itemDetails": "Dell P2725H 27-inch IPS monitor, height-adjustable stand, 3-year warranty",
  "deliveryAddress": "Head office, Level 5, IT Infrastructure team",
  "neededBy": "2026-12-30",
  "subtotal": 2535.00,
  "sstRate": 0.08,
  "sst": 202.80,
  "total": 2737.80,
  "quotationRef": "Q-NW-4471",
  "quotationValidUntil": "2026-12-30",
  "attachmentName": "Q-NW-4471.pdf",
  "aiChecks": "Price and quantity match the quote\nQuote valid until 30 Dec 2026\nCost centre: unit price under RM 1,000\nMaterial code matched from \"27-inch monitor\""
}
```

**CASE_ENDED**

```json
{
  "eventId": "evt-0199",
  "eventType": "CASE_ENDED",
  "requestId": "SR-1019",
  "occurredAt": "2026-11-30T16:00:00+08:00",
  "outcome": "CANCELLED",
  "reason": "Returned twice by the HOD"
}
```

## 11. Non-functional requirements

- **Desktop only**, designed at 1440 px wide. The layout must stay usable down to 1280 px.
- **Accessibility:**
  - WCAG 2.1 AA contrast in both themes.
  - Every action can be reached by keyboard, with a visible focus ring.
  - Form fields have labels.
  - Status is never shown by colour alone; chips always have text.
- **Time zone:** store timestamps in UTC or with an offset; always display in MYT with the "MYT" label.
- **Seed data:**
  - Redis is seeded with the people, vendors, requests and POs shown on the canvas, so every screen has content on first run.
  - All emails use the `.example` domain.
- **Reset:** a `POST /api/demo/reset` route, protected by a secret, plus an `npm run seed` script. Both delete only `ipp:` keys and reload the seed data before each session.
- **Upstash free tier:** it limits requests and storage. A demo stays well inside the limits, but avoid polling Redis from the UI. Refresh a page's data when it opens, and when the user clicks Refresh.
- **No real system calls** other than Opus: no Freshservice, SAP or Ariba.

## 12. Assumptions

1. In the second PO review, IT Procurement may still edit PO fields before approving, with the same rights as the first review.
2. The default quote deadline is 3 days after sending, at 17:00 MYT, and one reminder is sent the day before at 09:00 MYT.
3. "Average reply" and "Last quote" on P2 are calculated from RFQ history stored in the portal.
4. The portal, not Opus, generates the PO PDF.
5. Opus task completion is a REST callback that takes the flat JSON above. Exact URLs, authentication and task-id handling are to be confirmed with the Opus team.

## 13. Open questions for Gamuda

1. What do business units GB, GL and GE stand for, and what is the full list? Is each company tied to one business unit?
2. Does the requester enter an estimated cost today, and do HOD approval limits or the budget check depend on it?
3. Where is the vendor priority list kept today, who maintains it, and is it per category or per item? Does it differ by business unit?
4. How many vendors are usually asked for a quote? The PDF describes asking one vendor at a time; the demo asks several at once.
5. Do requesters ever need several different items in one request (for example a new-joiner kit)?
6. Should the approved PO be posted to SAP S/4HANA in the demo, or only shown as a PDF?
7. Are the scoring criteria and weights (price 40, lead time 20, spec fit 15, warranty 10, vendor priority 10, terms 5) acceptable?
8. Is an Immediate Superior approval needed in addition to the HOD? The PDF lists both emails.
