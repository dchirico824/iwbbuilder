# Task app spec

Sources: Asana trip template mapping (Nov 16), Derek tasking review (Nov 25), 12/1 tasking meeting review (Dec 6).

## Where work lives

| Kind of work | Salesforce home | Created by |
|---|---|---|
| Trip lifecycle (proposal → pricing → signed → cancelled) | **Trip Stage** (Opportunity) | Rep moves stage |
| Same step every trip | **Checklist Item** (Sugati Question template, Task? = true) | Template; Flow for conditional ones |
| Per-booking work (hotel, train, car, tour…) | **Supplier Booking** → `Booking_Stage__c` + `Booking_Action_By__c` | Line on the itinerary |
| Money | Sugati finance objects (Client Invoice, Credit Memo, Supplier Payment, Additional Cost) | Finance |
| One-off / exception | **Task** | A person, never a template |

Asana subtasks become **booking stages**, not tasks.

## Booking stages (`Booking_Stage__c`, Supplier Booking)

Research → Book → Pay Deposit → Complete Payment → Confirm → Final Details → **Booking Complete** · plus **Waiting on Client**, **Waiting on Partner**, On Hold, Modify. Field history on (prior stage kept when Waiting). Owner = `Booking_Assignee__c`. Done = `SB_Booking_Status__c` "Reconfirmed"; cancelled = "Cancelled".

In org already: validation rule `Supplier_Required_To_Book` (can't leave Research with a TBD supplier; Own Arrangement exempt). 20 checklist templates `sugati__Question__c` Q-0075…Q-0094. Q-0090 marked for deletion.

## A. Due date per stage (biggest gap) — Salesforce Flow

Due = done by. One definitive date per stage, set by rule.

| Stage | Set by | Rule | Field |
|---|---|---|---|
| Research | Trip builder | "Need back by" when flagged | `Booking_Action_By__c` |
| Book | Flow (v3, Dec 10 2026) | Dec 8 book-by rules from `IWB_Book_By_Rule__mdt` (see "Booking work at signing" below): hotels, rental cars, flights, trains at signing; restaurants 45 days before (or the supplier's window); car services a week after signing (at signing if departing within 120 days); experiences 2 days after signing; ferries 45 days before. Never earlier than today | `Booking_Action_By__c` |
| Confirm | Flow | Service date − supplier confirm lead (default 30). Override per booking | Supplier `Confirm_Lead_Days__c` + booking `Confirm_Lead_Days_Override__c` — **both added Dec 8 2026**. `sugati__S_Booking_Confirmation__c` turned out to be a channel picklist (Both/Email/SMS), not a lead time, so it was not reusable |
| Pay Deposit | Flow | Supplier payment terms; skip if none | `sugati__S_Payment_Terms_in_Days__c` |
| Complete Payment | Flow / manual | Supplier terms; some drivers paid after service | `sugati__SB_Supplier_Payment_Due_Date__c` |
| Final Details | — | Open for late client asks until service date | — |
| Booking Complete | Flow | Service date passes → complete. No arrival-day task | — |

Restaurant booking window: Supplier `BE_Booking_Lead_Time__c` (text, still empty on every supplier). `IWB - Booking Stage Due Date` reads it through `ISNUMBER()` and falls back to 14 days, so it works unconverted once the team fills it in.

**Built Dec 8 2026** (`force-app/main/default/flows/`). The org has "Deploy processes and flows as active" switched off, so flows deploy as Draft and are activated separately.

| Flow | What | State |
|---|---|---|
| `IWB_Booking_Stage_Due_Date` | After-save on Supplier Booking, fires on `ISCHANGED(Booking_Stage__c)`. The section A table above, one formula per stage | **Active** |
| `IWB_Stamp_Booking_Date_At_Contract_Signed` | Before-save on Opportunity; stamps `sugati__O_Booking_Date__c` when blank | **Active** |
| `IWB_Assign_Bookings_At_Contract_Signed` | After-save on Opportunity; assigns from `IWB_Booking_Lane__mdt`. No-op until the lane table has rows | **Active** (no-op) |
| `IWB_Booking_Complete_On_Service_Date` | Daily scheduled sweep; service date passed → Booking Complete | **Active**, next fire 06:00 UTC daily |

Verified on a throwaway trip with `scripts/verify-phase2a.mjs`: 11/11 stage rules behave as specified, including the two "leave the date alone" cases and the empty-lane no-op.

**Why the due-date flow is after-save, not before-save.** The Complete Payment rule reads `sugati__SB_Supplier_Payment_Due_Date__c`, which is a Sugati *formula* field, and formula fields are not available in before-save context — activation rejects it outright. Costs one extra DML per stage change. It cannot recurse: the entry condition is `ISCHANGED(Booking_Stage__c)` and the flow only ever writes the due date.

**Field-level security is part of the deploy.** New fields are invisible to the API until granted, and the symptom is a misleading `No such column` error rather than a permission error. The three phase 2a fields are granted on `IWB_Team_App_Access` (`force-app/main/default/permissionsets/`). Any future field needs the same.

**`sf project deploy --dry-run` does not catch flow activation errors.** Both bugs above (the formula field, and `StageName` needing `ISPICKVAL` rather than `=`) passed validation and only surfaced on activation. Activate as part of testing, not after.

**Known duplication:** the record-type lead-day ladder (Accommodation 90, Rail 60, Dinner 14…) now exists in both `IWB_New_Booking_Row_Starts_at_Research` and `IWB_Booking_Stage_Due_Date`. The create-time flow is live on real data, so it was left alone rather than refactored to share a formula. Consolidation candidate — if the ladder changes, change both.

### Decision (Peter, Dec 11 2026): due dates are seen and editable

"The due dates should be seen and editable." The flow still sets `Booking_Action_By__c` on every stage change, but the booker can now change the **current step's** date in the drawer; it lasts until the next stage change, when the flow sets the next step's date as before (a typed date does not carry over, so the next step never inherits a wrong date). The app writes the field in exactly one place, `setBookingDueDate()`; every other write still goes through `assertNoDueDateWrite`. The drawer marks a date that differs from the rule's ("Changed by hand (the rule says …)").

**Every step's date** shows beside the booking path: steps reached show the day they were reached (field history), the current step its due date, later steps the date the rule would give if the booking moved there today. Those come from Apex `IWBDueDates` (an invocable action, one call when a drawer opens), which runs the **real flow** inside a savepoint and rolls back, so the dates are never a copy of the formulas. It walks later steps first and then back to the current one, through On Hold, so the "leaving Book" completion checks don't refuse the preview; a hotel with no reservation ref gets a placeholder ref inside the savepoint only. Cost: about 14 queries per step walked (the booking automation), so at most ~6 steps per call, under the 100-query limit. A step whose rule gives no date of its own (e.g. Pay Deposit when the supplier has no payment terms) shows none.

### Decision (Peter, Dec 8 2026): the sweep runs as specified

Every booking whose service date has passed goes to Booking Complete, **including ones still in Research**. A Research-stage booking whose date passed was never booked, so this records a completion that did not happen — accepted, because all current data is test data. Measured Dec 8 2026 the first run hits **77 bookings**, all in Research, mostly on test trips. They can be changed or ignored.

(The earlier "~1,150 trips" estimate was wrong: `Booking_Stage__c` is only populated on lines created since `IWB_New_Booking_Row_Starts_at_Research` went in, not historically.)

### Two shape constraints this flow ran into

**A scheduled flow's start element does not support `filterFormula` at all.** Even `{!$Record.sugati__SB_To_Date__c} < TODAY()` fails with "The formula expression is invalid." The start therefore uses plain `<filters>` (which become the SOQL the schedule runs) and the date comparison, which needs `TODAY()`, lives in a Decision. The same restriction is why the earlier `{!ServiceEndDate}` formula-resource reference failed.

**How flows get activated here.** Setting `<status>Active</status>` on a **scheduled** flow and deploying it fails in this org: the deploy reports Failed with no component error, no test failure and no coverage warning, and the version stays Draft. Deploying the same file as Draft succeeds, so the shape is fine — activation-on-deploy simply does not work for scheduled flows.

The supported route is `FlowDefinition.activeVersionNumber`, in `force-app/main/default/flowDefinitions/`. Bump that number when a new version should go live; set it to 0 to deactivate. That keeps activation in the repo rather than as a click in Setup (rule 1).

`enableFlowDeployAsActiveEnabled` is also now on (`force-app/main/default/settings/Flow.settings-meta.xml`). It was off, which was worse than it sounds: `sf project deploy` accepted `<status>Active</status>`, reported **Succeeded**, and silently left the flow Draft.

Two gotchas met on the way: a Decision must carry `<defaultConnectorLabel>` or the version saves as `InvalidDraft`; and deploying an active flow to production needs org-wide Apex coverage ≥75%, which reads 0 until a full `sf apex run test --code-coverage` has populated it (then 92%).

The other three flows were activated through the Tooling API before `flowDefinitions/` existed, so they are Active in the org while their metadata still says Draft.

Open: Booking Date (`sugati__O_Booking_Date__c`) set on only 5 of ~1,150 trips — Flow should stamp it at Contract Signed.

## B. Research (only work before Contract Signed)

| Need | Build |
|---|---|
| Builder flags which lines need research (≈4 of 20) at Itinerary Approved / Pricing | `Needs_Research__c` on Supplier Booking — **added Dec 8 2026**. Set from the Build tab via `setResearchFlag()`. Only these reach the Italian team pre-signing |
| Research is the same booking record | Research stage → Book at signing |
| Two options for one slot | Supplier Booking Choice on the same slot; chosen stays, others drop but keep data |
| Researched item dropped | Close as not used, don't delete |
| Research after booking (add a day) | Modify → new line in Research |

Everything else (bookings, checklist) starts at **Contract Signed**.

## C. Booking attributes

| Attribute | Purpose | Field |
|---|---|---|
| Customization | Client asks for a change to a standard service; booker must see it; client must see it was heard | Check `sugati__S_SB_Service_Description__c` / `Booking_Note__c` first |
| Modification | Button → stage Modify, due today, what changed, notify owner, return to prior stage | `Booking_Stage__c` + history |
| Confirmation code | Hotels (some tours); internal only | `sugati__SB_Reservation_Confirmed__c` + text |
| Traveler birthdates | Required for tickets + trains | Show traveler list with DOB on those bookings |
| Included service | Tour with its own car service: one supplier, one email | Link transfer to tour |
| Know before you book | Allergies, occasions, booster seats, mobility | `Holiday_Question__c` + Room Allocation |

## D. Assignment (replaces Marianne's manual assigning)

**Changed Dec 10 2026 (Peter): capacity round robin.** At Contract Signed the whole trip goes to ONE Italian team booker, the active one with the most room left in `IWB_Booker__mdt` (see "Booking work at signing"). The region lane table stays in place, unused, for when regions and lanes are set. Checklist by role (see `roles.md`).

## E. Completion checks

| Check | When |
|---|---|
| Allergies confirmed (even if none) | Restaurant → Booked |
| Confirmation code entered | Hotel → Confirm |
| DOBs entered | Ticket / train → Book |
| Dates match the trip | Any save. Lodging overlap = **warning only** |

**Built Dec 11 2026, in Salesforce (decision #4).** The app only shows the message (EN or IT half of the rule's "English / Italiano" text) in a red box in the booking drawer when a stage move is refused.

| Check | Where | Rule |
|---|---|---|
| Reservation ref | Validation rule `Reservation_Ref_Before_Confirm` | Accommodation cannot move to Confirm or Final Details with `sugati__SB_Reservation_Ref__c` blank |
| Allergies | Validation rule `Allergies_Checked_Before_Leaving_Book` | Dinner / Lunch Reservation cannot move from Book to Pay Deposit, Complete Payment, Confirm or Final Details unless `Booking_Note__c` contains "Allergies checked:". The drawer's tick writes `Allergies checked: <date> <name>` on its own line (no new field; the note is 255 characters) |
| Traveller DOBs | Apex `IWBBookingChecks` (before update trigger `IWBBookingChecksTrigger`) | Rail, Int Flight, Dom Flights and Ferry cannot move from Book to those stages while the trip has no travellers or any traveller (`sugati__Group_Member__c`) lacks `sugati__GM_DOB__c`. Tours and Excursions are never blocked (Peter, Dec 11 2026); their drawer shows an amber note when DOBs are missing |

None blocks a pause (Waiting / On Hold / Modify) or Booking Complete, so the daily service-date sweep never fails. Dates-match is not built.

Drawer fields (existing Sugati fields, Dec 11 2026): Reservation ref (all lines), PNR and Ticket no. (Rail, flights, Ferry), a **Confirmed** tick that stamps `sugati__SB_Reservation_Confirmed__c` with now (untick clears it), the Allergies tick (restaurants), and a link to the Sugati Supplier Voucher (a read-only formula that is only filled once the trip is Booked). FLS for these is in `IWB_Team_App_Access`.

## F. Correspondence

Email the partner from the booking (Sugati template, pre-filled dates) → logged + sets Waiting on Partner automatically. Booking conversations go to **Slack** (already set up on Supplier Booking). Time in Waiting on Partner = partner response metric.


**Built Dec 11 2026 (Email partner):** the drawer's **Email partner** button opens the booker's own mail (mailto:, nothing is sent from Salesforce: partner and client email from Salesforce stays restricted to +livetest for now) with the subject "Booking request – <client surname> – <service> – <date>" and a body in Italian or English per the EN | IT switch: service, dates, times, number of travellers, room type, the client text, and the IWB reference (`sugati__O_Reference_Number__c`). It then logs a completed Email Task ("Emailed partner: …") on the line and moves the line to **Waiting on Partner**; field history keeps the stage it came from, so Resume works. Built in `lib/partner-email.ts` (tested). The Sugati template email and the time-in-Waiting metric are not built.

## G. Red flags

Today: long text `Contact.Red_Flags__c` + Google sheet. Target: multi-select picklist + optional comment, on trip **and** traveler. Icons on relevant bookings. Daily report: departing in 7 days + red flags. Values (draft): high maintenance, nervous traveler, first timer, mobility/accessibility, large group, neurodiverse, booked own components.

## H. Cancellation

One event: Cancelled → cancellation task to booking owner; booker enters supplier refund; trip builder enters client refund (`sugati__SB_Cancellation_Amt__c`). Whole trip: one action → all bookings Cancelled + task per owner.


**Built Dec 11 2026.** One line: the drawer's **Cancel booking…** asks for the supplier cancellation charge (`sugati__SB_Cancellation_Amt__c`, typed "120" or "120,50") and a reason, then saves status **Cancelled** (`sugati__SB_Booking_Status__c`), the amount and a `Cancelled: <date> <reason>` line in the note in one save (the stage is left as it was). Whole trip: **Cancel whole trip…** on the Bookings tab (liaison and owners) cancels every open line with the reason (the oldest note text is trimmed if a note is full). In Salesforce (Apex `IWBBookingCancel`, after-update trigger `IWBBookingCancelTrigger`): one **Client refund** Task per trip for the trip owner listing each cancelled line with its charge and reason, and one **Supplier cancellation** Task per booker holding cancelled lines (other than the person who cancelled). Cancelled lines leave My tasks, All tasks, the team load and reassigning. The client refund amount and Sugati's own cancellation totals are not touched.

## I. Checklist changes

Send invoice = stage, not task. Referral gift → monthly report (drop Q-0075). Rename "deep dive" → "Final call". Trip evaluation not for every client (rule TBD).

## J. Outside the trip

Ad hoc tasks related to a Supplier or nothing (vetting, partner updates). Suppliers editable from the app.


**Built Dec 11 2026 (Peter: "allow users to add new tasks"):** **Add task** on My tasks, in the booking drawer and on a trip's Bookings tab. A task is a standard Salesforce **Task** (no new fields): Subject (title), OwnerId (who it's for: any active IWB user, default me), ActivityDate (due), Description (notes), WhatId (related to the trip, one booking line, or nothing), Status Not Started. My tasks lists the person's open Tasks (All tasks: everyone's) in the same due buckets as the booking queue, with a "Task" badge; clicking one opens a panel to edit it, **Mark complete** (Status Completed) or **Reopen**. The drawer lists open Tasks on that line; the Bookings tab lists open Tasks on the trip and on any of its lines. Each list is one query (plus one for the trips of line tasks), loaded with the page or when the drawer opens, to stay inside the 50-subrequest limit. Code: `lib/tasks.ts`, `lib/salesforce/tasks.ts`, `app/task-actions.ts`, `components/tasks.tsx`.

**One list (Dec 11 2026, agreed with Peter):** My tasks is one list. Each booking line shows its open Tasks (WhatId = the line) nested beneath it, and each Task's open subtasks collapsed to a count ("▸ 2 subtasks", expanded on click). A line sits in the due bucket of the earliest due date among the line and its tasks, so an overdue task on a later line surfaces. A task of mine on a line that is not mine shows that line dimmed ("Not your booking"). Tasks on a trip, on nothing, or on anything else go in **Other tasks** after the lines, soonest first, with the trip name. The chips and stat cards count lines and tasks (Waiting and Research are line-only); the owner and trip filters apply to both. One extra query, only when needed, for the dimmed lines. Grouping in `lib/combined-work.ts` (tested).

**By trip (Dec 11 2026, Peter: task lists per client project, in categories as in Asana):** My tasks and All tasks have a **By due date | By trip** switch (remembered per browser). By trip shows one card per client trip (client = the trip's Account, trip name, travel dates, booker, open count), soonest departure first: the trip's own tasks at the top, then its booking lines in categories **Lodging, Car services, Trains, Restaurants, Tours & experiences, Flights & ferries, Other** (from the line's component type, `lib/by-trip.ts`), each line keeping its nested tasks. Tasks with no trip come last. The chips, owner and trip filters apply as in By due date. One extra query (trip facts, in parallel with the travellers). The trip's Bookings tab uses the same categories.

**Clearer layout (Dec 11 2026, Peter):** every row shows the subject in bold, the client (the trip's Account) in small capitals above it, and "For: <person>" (lines: the booker; tasks: the owner, highlighted on All tasks). The booking drawer and the task card start with the client and travel dates, the subject in bold, and "For: <person>".

**Preview, Expand, Where to find more (Dec 11 2026, Peter):** the drawer and the task card link to the trip's **Preview** in a new tab, for side-by-side review. **Expand** turns the drawer into a large centred panel (900px, dimmed page, Esc or the backdrop goes back) and widens the task card; the choice is remembered per browser. The drawer's **Where to find more** links to the supplier and the booking in Salesforce, the supplier's website, the library entry (`sugati__Activity__c`), the trip Preview and the client's digital itinerary, and lists what is **Missing** (no supplier email or phone; no reservation ref on a hotel from Confirm; travellers without a date of birth; no meeting point on a tour). `lib/find-more.ts`.

**Pause labels and folded tasks (Dec 11 2026, Peter):** a paused line shows a coloured label with a pause icon (amber "On Hold" / "Waiting on …", purple "Modify", with "from <step>") in My tasks, the drawer header and the Bookings tab, instead of the faint "‖". Tasks under a line are folded by default behind "▸ N tasks" (red with "N overdue" when one is overdue); a click opens them, and "Expand all tasks / Collapse all tasks" sits by the chips. Both views. (On the Bookings tab tasks are listed below the table, not under each line.)

**Supplier directory (Dec 12 2026, Peter):** a **Suppliers ↗** link in the top bar and under Build's "Change supplier" opens the Salesforce "All Suppliers" list view in a new tab.

**Subtasks (Dec 11 2026; new field approved by Peter: "Under a line or another task"):** a task under a booking line is a Task with WhatId = the line (above). A task can also have its own subtasks, one level deep, Asana style. New field **`Activity.IWB_Parent_Task_Id__c`** (label "Parent Task", Text 18): a custom lookup on Activity cannot point to Task, so it holds the parent's Id as text. In the task panel: the subtask list with tick-to-complete and **+ Add subtask** (same related-to as the parent; for the parent's owner by default). My tasks shows "N subtasks" on a parent and "↳ parent title" on a subtask. Rules in Salesforce (Apex `IWBTaskRules`, trigger `IWBTaskRulesTrigger`, before insert/update): a parent cannot be completed while a subtask is open; a subtask cannot have subtasks and a parent cannot become a subtask; the parent must exist; the Id is stored as 18 characters. FLS in `IWB_Team_App_Access`.

## Open questions

| # | Question | Owner |
|---|---|---|
| 1 | Lane list | IWB |
| 2 | Confirm lead times + restaurant windows | Italian team |
| 3 | Red-flag values | Derek |
| 4 | Cancellation policy | IWB owners |
| 5 | Email logging: force send-from-booking or Gmail extension? | Peter + IWB |
| 6 | Does a booking change update the Journey itinerary live? | Phase 0 (planner half still outstanding) |
| 7 | Tours with included car service: one booking or two linked? | Derek |

## Phase 2b — My Work (built Dec 9 2026)

The task app's first live screens, against the phase 2a rules.

| Piece | Where |
|---|---|
| Queue + research list reads, stage/assignee/note writes | `lib/salesforce/bookings.ts` |
| Types and the stage list, with no Salesforce client import | `lib/salesforce/booking-types.ts` |
| Due-date and price write guards, shared with the Build tab | `lib/salesforce/guards.ts` |
| Overdue / today / next 7 days / later bucketing | `lib/work-buckets.ts` |
| Screen and drawer | `app/my-work/`, `components/booking-drawer.tsx` |
| Strings (decision #5) and the EN \| IT switch | `lib/i18n/` (bookers default to Italian; see `roles.md`) |

**Salesforce owns the due date, enforced in code.** `setBookingStage` writes `Booking_Stage__c` and nothing else, then re-reads so the booker sees the date the Flow computed rather than an optimistic guess. `assertNoDueDateWrite` throws if any payload contains `Booking_Action_By__c`, so a future change cannot quietly start racing the Flow.

Design calls made along the way, none of which needed new fields:

- **Booking Complete is excluded from the queue.** It is terminal and the daily sweep moves lines there automatically, so including it would bury live work.
- **"This week" means the next 7 days**, not the calendar week — a booker cares how soon something is due, not which side of a Sunday it falls.
- **Research is a separate list**, not mixed into the queue, because per section B it is the only work that reaches the Italian team before Contract Signed.
- **Drawer records are pre-loaded** for the first 50 rows so opening one is instant. A queue is a working list, not a report; past that the drawer should fetch on demand.
- **Types live in their own module.** Client components need the stage list and the shapes, and importing them from `bookings.ts` dragged the REST client — and `node:fs` — into the browser bundle.

## Placeholder configuration (Dec 9 2026)

Everything the Dec 1 and Dec 8 meetings did not settle is a **placeholder**, stored as editable
custom metadata rather than hardcoded, so IWB can change any of it without a deploy and without
us. Each value below is an assumption, not a decision.

### Confirm lead — `IWB_Confirm_Lead__mdt`

Days before the service date a booking must be reconfirmed. Precedence: per-booking
`Confirm_Lead_Days_Override__c` → supplier `Confirm_Lead_Days__c` → this table → its `Default` row.

| Component (Supplier Booking record type) | Lead days |
|---|---|
| Accommodation | 30 |
| Private Road Transfer, Transfer, Private Speed Boat Transfer, Private Transfer with Excursion | 14 |
| Excursion, Tour | 14 |
| Rental Car | 14 |
| Dinner Reservation, Lunch Reservation | 7 |
| Rail, Ferry | 7 |
| Int Flight, Dom Flights | 3 |
| **Default** (anything else) | 30 |

Note: "fast trains" and "regional trains" were given separate rows in the meeting, but Sugati has
a **single `Rail` record type**, so they cannot be told apart. Both were 7 days, so nothing is
lost — if they ever need different leads, Rail needs splitting or a field to distinguish them.

### Scalars — `IWB_Setting__mdt`

| Setting | Value | Meaning |
|---|---|---|
| `Experience_Book_By_Days` | 2 | Days after Contract Signed by which an experience must be booked |
| `Status_Amber_Days` | 3 | A due date this close shows amber; past due shows red |
| `Lane_Fallback_Booker` | `marianne@italywithbella.com` | Assigned when no lane matches |

### Supplier payments (Dec 11 2026, new fields approved by Peter)

No Sugati field or object records a supplier payment (Payment Log is client card payments; Supplier Payment Due Date is a formula), so two Date fields on Supplier Booking: **`IWB_Deposit_Paid_On__c`** ("Deposit Paid On") and **`IWB_Balance_Paid_On__c`** ("Balance Paid On"), FLS in `IWB_Team_App_Access`. The drawer shows "Deposit paid to supplier" and "Balance paid to supplier" ticks from Pay Deposit onward (or on a line paused from there): ticking fills in today, the date can be changed, unticking clears it. The Payment_Due alert now treats a line as paid when Balance Paid On has a date (Sugati's due date is the final payment's), replacing the old guess "Confirm or later = paid".

### Red flags — `IWB_Deadline_Alert__mdt`

Thresholds and on/off are editable; the logic per `Alert_Key__c` lives in `lib/deadline-alerts.ts`, so
**renaming a key detaches it from its logic**. Unknown keys are skipped rather than guessed at.

| Rule key | Threshold | Fires when |
|---|---|---|
| `Unassigned_Booking` | 1 business day | No booker that long after Contract Signed |
| `Flight_Not_Booked` | 1 day | Flight still in Book after signing |
| `Hotel_Not_Booked` | 3 days | Hotel still in Book after signing |
| `Unconfirmed_Near_Travel` | 14 days | Any booking not at Confirm or beyond, trip that close |
| `Open_Bookings_Near_Travel` | 30 days | Any booking still in Research or Book, trip that close |
| `Payment_Due` | 3 days | Deposit or final payment due that soon and unpaid |
| `Final_Details_Missing` | 7 days | Trip that close and Final Details not done |

Weekends are excluded from the one business-day rule; **public holidays are not**, because the
Italian holiday calendar was not settled. That over-reports slightly around holidays, which is
safer than inventing a calendar.

### Lane table — `IWB_Booking_Lane__mdt`

36 rows: 4 regions (North, Central, South, Sicily & Sardinia) × 9 component types, every cell
primary **Placeholder Booker A**, backup **Placeholder Booker B**.

Lanes are keyed on component type × **region**, and region comes from a new
`sugati__Where_to_go__c.IWB_Region__c` picklist. **Every city currently has a blank region**, so
no lane matches today and every booking falls through to `Lane_Fallback_Booker` (Marianne) —
which is verified behaviour, not a guess. Assignment starts working properly once IWB sets a
region per city and replaces the placeholder bookers. Both are data edits, no deploy.

The placeholder bookers are not real usernames, so the User lookup finds nothing and the flow
falls through to the fallback even where a lane does match. That is deliberate: it fails to a
real person rather than to nobody.

## Phase 3 — trip page notes (Dec 9 2026)

Red flags are computed in `lib/deadline-alerts.ts` from `IWB_Deadline_Alert__mdt` and shown twice: as
chips in the trip header, and as a ⚑ on each booking row the flag is actually about, so a
header count can always be traced to rows.

**`paymentPaid` is derived from the booking stage**, because no field records whether a
supplier payment has gone out: a booking at Confirm or beyond is treated as paid. That is an
assumption and the reason `Payment_Due` can over-report on a booking that skipped stages.
Replace it as soon as a real paid indicator exists — `lib/salesforce/trip.ts` is the only
place it is derived, and an integration test pins the current behaviour.

**Missing dates of birth are surfaced on the Travelers tab.** Tickets and trains cannot be
booked without them (section C), and a booker discovering that at booking time is exactly the
failure the tab exists to prevent.

Traveller red flags come from the free-text `Contact.Red_Flags__c` that holds them today. The
multi-select replacement and its values are still owed by Derek (section G), so the text is
shown as-is rather than parsed into categories that might not match what he chooses.

## Traveller flags (Dec 9 2026)

"Red flags" was overloaded. It now means **traveller flags** — what the Italian team should
know at a glance about the people on a trip. The old meaning, work that is late, is now
**deadline alerts** (`IWB_Deadline_Alert__mdt`, `lib/deadline-alerts.ts`); the logic is
unchanged, only the names.

### Config — `IWB_Traveler_Flag__mdt`

Key, label, icon, translation key, sort order, active. IWB can add, relabel, reorder or
retire a flag without a deploy. Only the *derivation* is code.

| Flag | Icon | Derived from |
|---|---|---|
| Mobility / accessibility | ♿ | `sugati__S_GM_Mobility_Requirements__c`, falling back to Contact `sugati__S_C_Medical_Requirements__c` |
| Dietary | 🍽 | `sugati__S_GM_Dietary_Requirements__c`, falling back to Contact `sugati__Dietary_Requirements__c` |
| Kids / infant | 🧒 | `sugati__GM_Occupancy_Type__c` = Child/Infant, or age at departure under 18 |
| Older travellers | 👵 | `sugati__S_GM_Age_at_departure_date__c` ≥ 70 |
| Nervous traveller | 😬 | **no field** — manual picklist only |
| First time in Italy | 🇮🇹 | `Is_this_your_first_time_to_Italy__c` = "Yes" (Group Member) |
| Celebration | 🎉 | `O_Special_Occasion__c` on the trip |
| Repeat / VIP | ⭐ | `Been_to_Italy_before_Briefly_describe__c` (Group Member) |

Everything but Nervous comes from fields the post-signing form (`IWB_TravellerConfirmCtrl`)
already writes, so most flags need no extra data entry.

### New fields

`IWB_Traveler_Flags__c`, a restricted multi-select picklist, on **Contact** (per person) and
on **Opportunity** (whole party). A placeholder until the form captures these directly —
today it is the only way to record Nervous traveller. Values merge with derived flags, and a
flag set both ways shows once.

### Display

Icons only, one row, no wrapping, on every booking row and in the trip header. Label and
per-person detail are in the tooltip: "Gluten-free: Sarah". Rolled up from every traveller on
the trip, so a booker working one line still sees the wheelchair.

Labels are translatable; Italian is in `lib/i18n/it.ts`. A flag whose translation key is
missing falls back to its English `Label__c`, so a newly added flag is never blank.

### Two things real data forced

**"None" is not a dietary requirement.** A real traveller has `Dietary Requirements = "None"`,
which would have put a knife-and-fork icon on the card reading "None: Bake". `none`, `n/a`,
`no`, `nil`, `nothing` and `-` are all treated as no answer.

**Older is set at 70**, a judgement call rather than a fact. It exists so the booker thinks
about stairs, walking pace and long transfer days; flagging everyone over 60 would make the
icon meaningless. Change it in `lib/traveler-flags.ts` — it is one constant.

### Where icons show, and editing (Dec 10 2026)

- **Which lines a flag affects** is config: `Applies_To__c` on `IWB_Traveler_Flag__mdt`, Supplier
  Booking record type names separated by semicolons. Dietary → restaurants, lunch/dinner options,
  aperitivo, breakfast, excursions, tours. Mobility → accommodation, excursions, tours, transfers,
  rail, ferry. Kids and Older → accommodation, excursions, tours. Blank (Nervous, First time,
  Celebration, VIP) = trip-level only.
- **Shown:** trip header (icon + label chips, detail on hover/focus, "Edit flags" link); homepage
  cards (all flags); Build line rows and the line panel ("Travellers: for this line" with
  details); Bookings tab rows, My Work rows and the booking drawer (only the flags for that line).
- **Edited on the Travelers tab:** trip-level flags with a detail, saved to the trip's
  `IWB_Traveler_Flags__c` and the new **`IWB_Traveler_Flag_Notes__c`** (long text, one
  "Label: detail" line per flag, e.g. "Dietary: gluten free"; Peter approved this field Dec 10);
  and each traveller's dietary and mobility answers, written to the Sugati Group Member fields
  the post-signing form uses. Who can edit: `can.build` or `can.editChecklist`.

### Still to settle with Derek

The flag list, icons and the age threshold are all placeholders. The post-signing form does
not ask about nervousness at all, so that flag stays manual until it does.

## My Work screen (Dec 9 2026, step 6)

After the task app prototype (`lib/my-work.ts`, tested; `app/my-work/work-list.tsx`, `components/booking-drawer.tsx`):

- Filter chips: All, Overdue, Due today, This week (next 7 days incl. today), Waiting (Waiting on Client /
  Partner, On Hold), Research (stage Research or `Needs_Research__c`). Four stat cards; a click filters.
- Rows grouped by due bucket with counts: a stage badge (1–7 on the main path, ‖ for a pause), a component
  icon, title, stage · trip · service date, Research and TBD tags, traveller flags, due date in red/amber.
- The drawer sits beside the list (sticky): component, title, trip, facts (stage, due, supplier, service date,
  city, contact), a TBD note (Supplier Required To Book), the research note, the booking path as a stepper
  (click a step to move there), the pause states as chips, the note, final details. The due date stays
  read-only: the Flow sets it.
- **Trip context (Dec 11 2026):** a link to the trip's Bookings tab; the supplier's email and phone
  (`sugati__S_Email__c`, `sugati__S_Phone__c` or Mobile) as mailto:/tel: links; "This service": the
  client-facing Service Description (`sugati__S_SB_Service_Description__c`, shown as text) and the trip
  builder's internal Notes (`sugati__SB_Notes__c`); and the travellers with dates of birth (missing ones in
  red, with a count), dietary and mobility needs. The travellers come from the query the page already runs
  for traveller flags, so the drawer adds no Salesforce call; rows past the preloaded drawers still load
  their detail on click (`loadBookingDetail`).
- **Documents (Dec 11 2026):** supplier confirmations, tickets and vouchers are uploaded from the drawer as
  Salesforce Files on the Supplier Booking (ContentVersion with `FirstPublishLocationId` = the booking), so they
  also show on the booking's Files list in Salesforce. PDF and images only, up to 10 MB (the file passes through
  the Worker in memory; refused with a clear message above that). Upload is a route
  (`POST /api/booking-files/<booking>`) because server actions cap bodies at 1 MB. Downloads go through
  `GET /api/booking-files/<booking>/<version>` as the signed-in user, only for a file on that booking; PDFs and
  images open in the browser, anything else downloads. A booker can remove a file they added (it goes to the
  recycle bin). The list loads when the drawer opens.
- **Tour details (Dec 11 2026):** on Tour and Excursion lines the drawer edits this trip's confirmed meeting
  point (`sugati__SB_Pickup_Point__c`) and guide WhatsApp / phone (`sugati__SB_Phone_No__c`), the same two line
  fields Build's "This tour" box writes, and shows the library's usual meeting point and guide contact
  (`sugati__SB_What_to_do__r`) as a hint. The guide's name is **`IWB_Guide_Name__c`** ("Guide Name", Text 120,
  added Dec 12 2026 with Peter's OK), edited in the drawer and in Build's "This tour" box.
- **Pauses, Resume and Modify (Dec 11 2026):** a paused line (Waiting on Client / Partner, On Hold, Modify)
  shows the main stage it paused from, read from `Booking_Stage__c` field history (the newest change whose old
  value is a main stage, so a chain of pauses is skipped), in My tasks ("from Confirm") and in the drawer, where
  **Resume at <stage>** moves it back (Book if the history has none; completion checks still apply). Choosing
  **Modify** first asks what changed: `Modify: <date> <text>` is added to the note in the same save as the
  stage (255-character limit, "shorten it first" if full), and Salesforce gives the trip owner a Task on the
  booking quoting it (Apex `IWBBookingModify`, after-update trigger `IWBBookingModifyTrigger`; best effort,
  never blocks the save). "Due today" for Modify is the due-date Flow's job, not the app's.
- **Reassign (Dec 11 2026):** roles with `can.reassign` (liaison, owners) get a booker picker: in the drawer
  ("Assigned to"), per line on the trip's Bookings tab, "Reassign all open lines on this trip to…" on the
  Bookings tab, and under the booking team load table "Move a booker's open lines on a trip" (from, trip with its
  open count, to). The choices are the active `IWB_Booker__mdt` users plus the fallback booker; the server action
  checks the role and the target again. Only `Booking_Assignee__c` is written (`assignBooking` for one line,
  `assignBookings` with the same guards for a trip's open lines). Open = the stages a booker's load counts.
## Booking work at signing (built Dec 10 2026)

Peter's Dec 8 book-by rules, plus capacity round robin (decision cards Dec 10: "Capacity round robin", "Approve, and block TBD").

**Apex `IWBBookingWork`** (triggers `IWBBookingWorkTrigger` on Opportunity, `IWBBookingLineTrigger` on Supplier Booking), tests `IWBBookingWorkTest`. Apex rather than a flow so lines save one by one: a line that fails stays as it was and the trip owner gets a Task; the trip's own save never fails. `IWB_Assign_Bookings_At_Contract_Signed` is switched off (`flowDefinitions` activeVersionNumber 0), its file kept.

| Line at Contract Signed | Result |
|---|---|
| Bookable record type (the same list as `IWB_New_Booking_Row_Starts_at_Research`), real supplier, stage Research or blank | **Book** + the trip's booker, in one save, so the booker is set when the due date is |
| No supplier, or a "… TBD" placeholder supplier | Stays in **Research** (filtered out before saving). The app flags it "Can't book: supplier TBD" |
| Own Arrangement (record type `Own Arrangement` or the checkbox) | **Final Details**, no booker |
| Not bookable, already past Research, or Cancelled | Untouched |

- **One booker per trip**: the active `IWB_Booker__mdt` row with the most room (Capacity − open bookings, Book through Final Details); a tie goes to whoever holds fewer bookings overall, then by name. (A "least recently assigned" tie-break would need a field to remember it; fewer bookings overall evens out the same way.) Nobody active → `Lane_Fallback_Booker`. Over capacity still assigns, and shows on My Work's "Booking team load" for liaison/owner roles.
- **Lines added after signing** (created, or given a real supplier, on a trip at Contract Signed / Booked) go to Book with the trip's booker, in a queued job a moment later (in the line's own save the due-date flow did not recalculate the Book date; verified). Exceptions: `Needs_Research__c` stays in Research; Own Arrangement → Final Details.
- **Validation** `Supplier_Required_To_Book` now also blocks a "… TBD" supplier (name contains TBD) from Research → Book by hand. Backup of the old rule in `data/backups/`.
- **Rental Car → Car Hire**: the 4 lane rows and the confirm-lead row said "Rental Car"; the record type is "Car Hire". Values fixed (row names unchanged).
- The Research ladder in `IWB_New_Booking_Row_Starts_at_Research` is left alone, so **the Book dates no longer match it** (Research still uses Accommodation 90, Rail/Flights 60, …).
- `IWB_Setting.Experience_Book_By_Days` is no longer the source of the experience rule: the 2 days live in the Excursion and Tour rows below.

### Book by — `IWB_Book_By_Rule__mdt`

Date = anchor + Offset Days, never earlier than today. S = the trip's Booking Date (stamped at Contract Signed), D = the line's From Date. No row → the old lead-day ladder.

| Component (record type) | Anchor | Offset | Instant if departing within | Label |
|---|---|---|---|---|
| Accommodation | Signing | 0 | — | Hotels: at signing |
| Car Hire | Signing | 0 | — | Rental cars: at signing |
| Int Flight, Dom Flights | Signing | 0 | — | Flights: at signing |
| Rail | Signing | 0 | — | Trains: at signing (fast trains) — open question 1 |
| Dinner Reservation, Lunch Reservation | Service | −45 (a numeric supplier `BE_Booking_Lead_Time__c` replaces it) | — | Restaurants: 45 days before |
| Private Road Transfer, Transfer, Private Speed Boat Transfer, Private Transfer with Excursion | Signing | +7 | 120 days → at signing | Car services: a week after signing |
| Excursion, Tour | Signing | +2 | — | Experiences: 2 days after signing — open question 2 |
| Ferry | Service | −45 | — | Ferries: 45 days before (to confirm) — open question 4 |

### Bookers — `IWB_Booker__mdt`

| Booker | Username | Active | Capacity |
|---|---|---|---|
| Daniela Cerboncini | daniela@italywithbella.com | ✓ | 40 |
| Giulia Blangiforti | giulia@italywithbella.com | ✓ | 40 |
| Leonardo Giuzio | leonardo@italywithbella.com | ✓ | 40 |
| Lorenzo Santamaria | lorenzo@italywithbella.com | ✓ | 40 |
| Valentina Bramardi | valentina@italywithbella.com | ✓ | 40 |

`Handles__c` (booking types) is empty and not used yet: for when lanes and types come in.

### Verified

`node scripts/verify-book-by.mjs` on two new TEST- trips (one departing in 200 days with a line of every type plus a TBD, an Own Arrangement and a City Info line; one departing in 60 days): **59/59** — stage, book-by date and single booker per line, the trip save with the TBD line, the validation, a line added after signing, and the booker's My Work.

### Open questions

| # | Question | Owner |
|---|---|---|
| 1 | Regional vs fast trains: split `Rail`, or add a field? | Peter + IWB |
| 2 | Experiences "1–2 days": after signing or before service? | Italian team |
| 3 | Car services "7 days after invoice": invoice sent or invoice paid (= signing)? | Derek |
| 4 | Ferry book-by rule | Italian team |
| 5 | Real lane list (still placeholders; every city's `IWB_Region__c` is blank) — round robin is used meanwhile | IWB / Marianne |
## Team notes (Dec 12 2026)

From the team's feedback on the task app. No new fields: all existing Sugati fields.

- **Booking details by type** in the drawer (`lib/line-details.ts`): hotel check-in/out, nights, room type and details, rooms; train and flight times, from/to (Sugati's From/To Place Location formulas), class, train or flight number; car pickup time, route, vehicle; restaurant date, time, party size. Restaurant drawers hide the Supplier fact (the restaurant is the place).
- **Times**: Build writes `sugati__S_SB_From_Time__c` / `To_Time__c` (Time); the drawer used to read only the 5-character text fields `sugati__SB_From_Time__c`. It now prefers the Time field and falls back to the text one.
- **Car service box** (Private Road Transfer, Transfer, boat, car hire, driver): pickup / meeting point (`sugati__SB_Pickup_Point__c`, the same field a tour's meeting point uses), drop-off point (`sugati__SB_Drop_off_Point__c`), driver name (`sugati__SB_Name_Of_Driver__c`), driver phone (`sugati__SB_Phone_No__c`). "Where to find more" flags a car service with no pickup point.
- **Add task** on Tasks offers the trips in the list (a filtered trip first); By trip has an Add task per trip that offers the trip or one of its lines.
- **Search** on Tasks (`lib/task-search.ts`): every word typed must match the client, trip, title, supplier, type or category label, stage, assignee, or a task's notes; accents ignored. A line stays with all its tasks when it or one of its tasks matches.
- **Suppliers link** opens Peter's Supplier Directory tab (`/lightning/n/Supplier_Directory`).

## Team notes (Dec 15 2026)

- Tasks opens **By trip** by default (a choice of By due date is remembered per browser); each category (Lodging, Car services, Trains…) is its own spaced block with a header and count.
- Saving a tour's confirmed details in the drawer also removes the builder's meeting point / guide sentences from the client text (see spec-trip-builder.md, Team notes Dec 15).
- Dates on the task side (Tasks list, task drawer, trip headers, files, dates of birth) read "Jan 5, 2027": short month, day, year, the same in Italian (Peter, Dec 15 2026; `lib/task-date.ts`). Date inputs stay the browser's own picker.

## Booking conversation (Dec 15 2026, Peter)

The task drawer has a **Conversation** box. Bookers and the trip builder use it for questions and issues about a line. Messages are Chatter text posts on the Supplier Booking (feed tracking is on), so they stay with the booking and also show in Salesforce. Sending a message pings the other side by Slack DM: the trip owner when the booker writes, otherwise the booker. The DM comes from the "IWB Team App" Slack bot (Worker secret `SLACK_BOT_TOKEN`, scopes chat:write, users:read, users:read.email; people are matched by email). It links to `/my-work?scope=all&line=<id>`, which opens that drawer. Without the token, messages still save and the drawer says the ping didn't go out. This replaces the "Slack thread" planned in the drawer (roles.md).

## Derek's Dec 17 notes, batch 3: tasks and pricing (Dec 17 2026)

- **Date and time on every booking:** the After booking section has the line's date (From date; the To date and Day number move with it) and its time (Pick-up time for cars, Departure for trains, Start for tours, Table time for restaurants) on every line but hotel stays.
- **Change notice:** when the booker changes a booking's date, time, meeting/pick-up point or drop-off, a message goes into the booking's conversation (and a Slack ping where set up) telling the trip builder to check the client text and At a glance.
- **Text vs time check:** the drawer and Build's line panel warn when the client text names a time that is not the line's time.
- **Priced vs paid:** under Actual cost paid, the drawer shows the Pricing tab's cost (supplier currency) and client price, and the difference from what was paid when the currencies match.
- **Allergies:** food and wine tours (cooking class, food tour, tasting…) get the "Allergies checked" box, like restaurants.
- **Client info from the task:** Travellers and Checklist links in the drawer header.
- **Where to find more:** from Confirm on, a car, tour or table with no time is listed as missing.
- **Pricing tab:** each line has "Details for booking": the time and notes for the booker, saved on the line's From time and Booking Note.
