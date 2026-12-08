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
| Book | Flow | Hotels: at signing. Trains: when sales open (~90 days out). Restaurants: per-restaurant window. Others: lane default | `Booking_Action_By__c` |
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
| `IWB_Booking_Complete_On_Service_Date` | Daily scheduled sweep; service date passed → Booking Complete | Metadata Active; **activation blocked, see below** |

Verified on a throwaway trip with `scripts/verify-phase2a.mjs`: 11/11 stage rules behave as specified, including the two "leave the date alone" cases and the empty-lane no-op.

**Why the due-date flow is after-save, not before-save.** The Complete Payment rule reads `sugati__SB_Supplier_Payment_Due_Date__c`, which is a Sugati *formula* field, and formula fields are not available in before-save context — activation rejects it outright. Costs one extra DML per stage change. It cannot recurse: the entry condition is `ISCHANGED(Booking_Stage__c)` and the flow only ever writes the due date.

**Field-level security is part of the deploy.** New fields are invisible to the API until granted, and the symptom is a misleading `No such column` error rather than a permission error. The three phase 2a fields are granted on `IWB_Team_App_Access` (`force-app/main/default/permissionsets/`). Any future field needs the same.

**`sf project deploy --dry-run` does not catch flow activation errors.** Both bugs above (the formula field, and `StageName` needing `ISPICKVAL` rather than `=`) passed validation and only surfaced on activation. Activate as part of testing, not after.

**Known duplication:** the record-type lead-day ladder (Accommodation 90, Rail 60, Dinner 14…) now exists in both `IWB_New_Booking_Row_Starts_at_Research` and `IWB_Booking_Stage_Due_Date`. The create-time flow is live on real data, so it was left alone rather than refactored to share a formula. Consolidation candidate — if the ladder changes, change both.

### Decision (Peter, Dec 8 2026): the sweep runs as specified

Every booking whose service date has passed goes to Booking Complete, **including ones still in Research**. A Research-stage booking whose date passed was never booked, so this records a completion that did not happen — accepted, because all current data is test data. Measured Dec 8 2026 the first run hits **77 bookings**, all in Research, mostly on test trips. They can be changed or ignored.

(The earlier "~1,150 trips" estimate was wrong: `Booking_Stage__c` is only populated on lines created since `IWB_New_Booking_Row_Starts_at_Research` went in, not historically.)

### Two shape constraints this flow ran into

**A scheduled flow's start element does not support `filterFormula` at all.** Even `{!$Record.sugati__SB_To_Date__c} < TODAY()` fails with "The formula expression is invalid." The start therefore uses plain `<filters>` (which become the SOQL the schedule runs) and the date comparison, which needs `TODAY()`, lives in a Decision. The same restriction is why the earlier `{!ServiceEndDate}` formula-resource reference failed.

**Activation by deploy is currently blocked.** `enableFlowDeployAsActiveEnabled` was off, so `sf project deploy` accepted a flow with `<status>Active</status>`, reported **Succeeded**, and silently left it Draft with no scheduled job — a green deploy that did not do what the metadata said. That preference is now enabled from `force-app/main/default/settings/Flow.settings-meta.xml`.

With it on, deploying an active flow to production runs Apex tests, and the org has **3 pre-existing failures in `IWBRoomDesignationTest`** (8 tests, 3 fail standalone with "Sugati replaced the hotel copy while populating the room" — unrelated to anything in this branch). Restricting to passing classes with `RunSpecifiedTests` then fails the org-wide 75% coverage gate, with no component error and no test failure reported. So the sweep's metadata is Active in `force-app/` but the org has not accepted it yet. **Fixing `IWBRoomDesignationTest` is the prerequisite.**

The other three flows were activated through the Tooling API before this preference existed, so they are Active in the org while their metadata still says Draft. That keeps `force-app/` deployable; the sweep is the only component that currently fails a full deploy.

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

Lane table: component type × region → primary booker + backups. Assign at Contract Signed with section A dates. Checklist by role (see `roles.md`).

## E. Completion checks

| Check | When |
|---|---|
| Allergies confirmed (even if none) | Restaurant → Booked |
| Confirmation code entered | Hotel → Confirm |
| DOBs entered | Ticket / train → Book |
| Dates match the trip | Any save. Lodging overlap = **warning only** |

## F. Correspondence

Email the partner from the booking (Sugati template, pre-filled dates) → logged + sets Waiting on Partner automatically. Booking conversations go to **Slack** (already set up on Supplier Booking). Time in Waiting on Partner = partner response metric.

## G. Red flags

Today: long text `Contact.Red_Flags__c` + Google sheet. Target: multi-select picklist + optional comment, on trip **and** traveler. Icons on relevant bookings. Daily report: departing in 7 days + red flags. Values (draft): high maintenance, nervous traveler, first timer, mobility/accessibility, large group, neurodiverse, booked own components.

## H. Cancellation

One event: Cancelled → cancellation task to booking owner; booker enters supplier refund; trip builder enters client refund (`sugati__SB_Cancellation_Amt__c`). Whole trip: one action → all bookings Cancelled + task per owner.

## I. Checklist changes

Send invoice = stage, not task. Referral gift → monthly report (drop Q-0075). Rename "deep dive" → "Final call". Trip evaluation not for every client (rule TBD).

## J. Outside the trip

Ad hoc tasks related to a Supplier or nothing (vetting, partner updates). Suppliers editable from the app.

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
