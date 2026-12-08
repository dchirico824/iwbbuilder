# Phase 2a plan — Salesforce rules (needs Peter's approval)

Rules live in Salesforce (CLAUDE.md decision 4). The app only writes `Booking_Stage__c`; everything below happens in Flows.

## What already exists in the org (Dec 8 2026)

| Flow | Does |
|---|---|
| `IWB_New_Booking_Row_Starts_at_Research` (before-save, active) | New bookable row → stage Research; Due Date = service date − lead time (hotel/rail/flight 90/60, tours 45, cars 30, restaurants 14; never in the past). **Insert only** |
| `IWB_Email_Supplier` (screen flow, active) | Email the supplier from a booking (IT/EN template), log it, add an Updates line, move Research → Book |
| `IWB_Row_Text_Defaults` (before-save, active) | Itinerary title/description. **Title goes stale when dates change** (phase 0) |
| `IWB_Contract_Signed_Moves_Stage` | **Inactive** |

None of these are in `force-app/` yet.

## Step 0 — get the org's Flows into the repo (no org change)

```
sf project generate --name . --manifest   # once, if sfdx-project.json missing
sf project retrieve start --target-org iwb --metadata "Flow:IWB_*"
```

Commit as-is. Every later change is a diff on these files.

## Proposed changes

| # | Change | How | New fields? | Risk |
|---|---|---|---|---|
| 1 | **Due date follows the stage**: when `Booking_Stage__c` changes, set `Booking_Action_By__c` for the new stage | New before-save Flow `IWB_Booking_Stage_Due_Date` (on update, stage changed). Book = existing lead-time rule; Confirm = service date − confirm lead (default 30); Pay Deposit / Complete Payment = `sugati__SB_Supplier_Payment_Due_Date__c` when set; Final Details / Waiting / On Hold = unchanged; Modify = today | **Q1** confirm lead per supplier needs a field (default 30 until then) | Low — before-save, own Flow |
| 2 | **Auto Booking Complete**: service date passed → stage Booking Complete | Scheduled Flow `IWB_Booking_Auto_Complete`, daily 02:00 Rome: rows with To Date (or From Date) < today, stage not Booking Complete, status not Cancelled | No | Low. Also clears them from My Work |
| 3 | **Title refresh on date change** | Edit `IWB_Row_Text_Defaults`: recompute `SB_Itinerary_Title__c` when From/To Date changes and the title still matches the generated pattern (don't overwrite hand-edited titles) | No | Medium — touches a live Flow; retrieve first, diff, test on `TEST-` trip |
| 4 | **Assignment by lane at Contract Signed** | After-save Flow on Trip stage → Contract Signed: set `Booking_Assignee__c` on unassigned rows from a lane table (component × region → user) | **Q2** lane table = new Custom Metadata Type `IWB_Lane__mdt` (component, region, primary, backup) | Medium. Blocked on IWB's lane list |
| 5 | **Contract Signed stamps Booking Date** | Same Flow as 4: set `sugati__O_Booking_Date__c` = today if blank (checklist due dates count from it) | No | Low |
| 6 | Option lines follow the base line's dates | Wait for the planner half of phase 0 | — | — |

## Decisions needed from Peter

| # | Question | Recommendation |
|---|---|---|
| Q1 | Add a number field on Supplier: **Confirm days before service** (default 30)? `sugati__S_Booking_Confirmation__c` is an empty picklist — reuse only if its values fit | Add `Confirm_Days_Before__c` (Number). Restaurants reuse `BE_Booking_Lead_Time__c` for the booking window |
| Q2 | Lane table as Custom Metadata (`IWB_Lane__mdt`) — deployable from the repo, editable in Setup | Yes |
| Q3 | Who owns rows nobody's lane covers? | Marianne (liaison) as fallback |
| Q4 | OK to edit `IWB_Row_Text_Defaults` (change 3)? | Yes, after retrieving it |

## Order once approved

1. Step 0 retrieve + commit
2. Changes 2 and 5 (no decisions needed)
3. Change 1 (with default 30 until Q1)
4. Change 3
5. Change 4 when IWB sends the lane list

Each: deploy with `sf project deploy start --target-org iwb`, then test on a `TEST-` trip and query the result (rule 10).
