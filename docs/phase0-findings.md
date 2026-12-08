# Phase 0 findings — does Sugati's automation fire on API writes?

**Status: API half complete, planner half in progress.** Run 2026-12-07/08 against production (`iwb`, org `00DQH00000NDxY72AL`) as `dc@italywithbella.com` (Derek Chirico).

Test trip: **`TEST- Phase 0 API vs Planner`** — `006P100000gA6juIAC`. Safe to delete.

## Verdict (API half)

**API writes are viable for the Build tab.** Supplier Booking lines inserted through the plain REST API are not inert — Sugati's package trigger (`sugati.SupplierBookingTrigger2`, active) and IWB's own record-triggered Flows both run on them, and the line comes out looking like a planner line in most respects: component name, nights, supplier name, itinerary text, the task-app fields.

But three things the planner does are **not** done for us, and the Build tab will have to do them itself:

1. `sugati__SB_Order__c` is left null — nothing orders the line.
2. `sugati__S_SB_Option_Number__c` is always stamped `1`, even on a second line in the same choice group. Two options both claiming "option 1".
3. `sugati__Supplier_Booking_Choice__c` is never created — the app has to create the choice group and link both lines to it.

And one thing is **flatly broken**, which is the real headline:

4. **Prices written via the API do not price.** A Supplier Cost inserted with `SC_Cost__c = 1500` leaves every total at zero — line, trip and client. Sugati's costing engine lives behind the planner's own LWC controller and is not callable from outside the package.

See [Totals and pricing](#totals-and-pricing) for what that means for phase 4.

## What actually runs on an API write

Worth knowing *whose* automation we're relying on, because it changes how much we can trust it:

| Source | Status | What it does on our inserts |
|---|---|---|
| `sugati.SupplierBookingTrigger2` (managed) | Active | Component name, option number, revenue country, costing type, commission term |
| `sugati.SupplierBookingTrigger` (managed) | **Inactive** | — |
| IWB Flows on Supplier Booking (`IWB_Row_Text_Defaults`, `IWB_New_Booking_Row_Starts_at_Research`, `IWB_New_Booking_Private_Details`, `IWB_Row_Final_Message`, `IWB_Row_Generic_Photos`, `IWB_Recommendation_Rows_Park_On_Day_1`, `IWB_Trip_Template_Stamp`) | Active | Itinerary title/description/at-a-glance, booking stage, action-by date, task title, final details, supplier contact details |
| `IWBHotelRoomTextTrigger`, `IWBMealVisibility` (ours) | Active | Room/meal text |
| Formula fields (`SB_Night__c`, `S_SB_Night_Display__c`) | n/a | Recompute on any save, no automation needed |

So a good share of the "it just works" is **our own Flows**, which are record-triggered and therefore fire on any DML by construction. Sugati's contribution is real but narrower.

## Action-by-action: API half

Every row below is backed by a before/after snapshot diff (`scripts/phase0/snapshot.mjs` + `diff.mjs`); snapshots are in `C:\Users\peter\iwb-phase0-tmp\`.

### 1. Create the trip (`Opportunity`)

Created clean via REST. Sugati initialised ~25 total/commission fields to `0` and generated a Journey booking token, so trip-level automation does run.

**But the trip came up with nothing attached**: no Client Group, no Group Members, no Selected Itinerary Content Categories. A planner-built trip of comparable shape (`006P100000eqbfZIAQ`) has 1 Client Group, 1 Group Member and 56 Selected Itinerary Content Category records. Also `sugati__O_Adult__c` is **not writable** — pax is derived from Group Members, so the app can't set a traveller count directly.

*Implication:* the Build tab should never create trips. Trips keep being born in Sugati; the app only adds lines to them.

### 2. Create a priced accommodation line

Inserted an Accommodation Supplier Booking (`SB-0000009050`, Argentina Residenza Style Hotel, Rome, Day 1, 1–4 Jun 2027) setting only: record type, trip, supplier, where-to-go, day, dates, rooms, show-in-itinerary/invoice.

Sugati and our Flows filled in, unprompted:

| Field | Value | Who |
|---|---|---|
| `SB_Component_Name__c` | `Accommodation` | Sugati |
| `S_SB_Option_Number__c` | `1` | Sugati |
| `SB_Costing_Type__c` | `Markup` | Sugati |
| `SB_Revenue_Country_Id__c`, `S_SB_Supplier_Commission_Term__c` | set | Sugati |
| `SB_Night__c` / `S_SB_Night_Display__c` | `3` / `3 nights` | formula |
| `SB_Itinerary_Title__c` | `Argentina Residenza Style Hotel (3 nights)` | IWB Flow |
| `SB_Itinerary_Description__c`, `SB_Itinerary_At_A_Glance__c` | full property copy pulled from the Supplier | IWB Flow |
| `Booking_Stage__c` / `Booking_Action_By__c` | `Research` / `2027-03-03` | IWB Flow |
| `Task_Title__c`, `Task_Link__c`, `Is_Task__c` | set | IWB Flow |
| `Final_Details_Draft__c`, `Supplier_Contact_Details__c` | set | IWB Flow |
| **`SB_Order__c`** | **null** | **nobody** |

That last row is the gap. Everything else arrives for free.

### 3. "Add option" copy

Inserted a second Accommodation line (`SB-0000009051`, Donna Camilla Savelli Hotel) with the same day and dates, pointed at a choice group, and **deliberately left `S_SB_Option_Number__c` unset** to see whether Sugati would number it.

- Sugati stamped it **`1`** — the same number as the original line. It does not look at the choice group and does not increment.
- No `Supplier_Booking_Choice__c` record existed; the script had to create one (`SBCh-00000013`) and back-link the original line.
- Everything else (itinerary text, nights, task fields) populated correctly for the second line.

So "Add option" via API is three writes the app owns end to end: create the choice, link line 1 as option 1, create line 2 as option 2.

### 4. Change dates on a line

Moved `SB-0000009050` from 1–4 Jun to 1–5 Jun.

| Field | Result |
|---|---|
| `SB_Night__c` | 3 → 4 ✅ (formula) |
| `S_SB_Night_Display__c` | "3 nights" → "4 nights" ✅ |
| `SB_Itinerary_At_A_Glance__c` | rewritten with the new dates and "4 nights" ✅ |
| **`SB_Itinerary_Title__c`** | **still says "(3 nights)"** ❌ |

The title is set once on insert and never refreshed, so it goes stale the moment dates change. The client-facing itinerary would show a line titled "Argentina Residenza Style Hotel (3 nights)" over a 4-night stay. This is **our** Flow (`IWB_Row_Text_Defaults`), not Sugati's, so it's ours to fix.

Note also: the **option line did not follow** the parent's date change — `SB-0000009051` is still 1–4 Jun while option 1 is 1–5 Jun. Whether the planner keeps options in sync is a question for the planner half.

### 5. Change vehicles 2 → 3

`SB_Total_Vehicle__c` on the transfer line (`SB-0000009052`) went 2 → 3 cleanly, and **nothing else moved** — no itinerary text change, no recost. The transfer line had no cost records at the time, and given that a priced line doesn't recost either (see below), there is no reason to expect a vehicle change would. The planner half should confirm whether the planner itself recosts on a vehicle change.

### 6. Line order

Answers open question #5 in `docs/spec-trip-builder.md`.

`sugati__SB_Order__c` is a plain writable number that the **planner** assigns as a trip-wide creation sequence — 1…N across the entire trip, not restarting per day. On a planner-built 55-line trip it runs 1–55; day 1 holds orders 1, 13, 14, 15 … 54 while day 2 holds 2–8. Within a day the planner sorts lines by Order. It is **not unique** — on a 118-line trip the value `1` appears on both day 3 and day 9, so it can't be treated as a key.

API inserts leave it null on every line. The Build tab must assign it, and since the planner's own numbering is a global creation counter rather than anything positional, the app should set it to `max(SB_Order__c on the trip) + 1` per inserted line to stay consistent with what the planner would have done.

## Totals and pricing

This is where API writes break down, and it is worth being precise about where.

### How a price is actually stored

Price is **not** on the Supplier Booking. The chain is:

```
Supplier_Booking__c
  └─ Supplier_Cost__c          (SC_Cost__c = the number a user types)
       └─ Individual_Booking_Detail__c   (one per Group Member — the real money)
  + Supplier_Cost_Payment__c   (per supplier, per trip)
```

A Client Group is mandatory: inserting a `Supplier_Cost__c` without `SC_Client_Group__c` fails outright with `REQUIRED_FIELD_MISSING`. So nothing can be priced on a trip with no travellers.

### What the API write did

Created a Client Group + one Group Member, then a Supplier Cost on the stay line with `SC_Cost__c = 1500`, `SC_Quantity__c = 1`, EUR supplier currency.

Sugati's Apex **did** fire — it created the `Supplier_Cost_Payment__c` (`SCP-00118`) by itself, resolved the exchange-rate lookup, stamped supplier name/id, costing type and the effective ROE of 0.92. Pax on the trip went 0 → 1 off the Group Member. So the trigger path is alive.

But:

| Field | Value after the write |
|---|---|
| `SC_Cost__c` | `1500` (what we wrote) |
| `S_SC_Gross_Cost_Supplier_Currency__c` | **null** |
| `S_SC_Gross_Sell_Price_Booking_Currency__c` | **null** |
| `SB` → `S_SB_Total_Gross_Sell_Price_Booking__c` | **0** |
| `SCP_Total__c` | **0** |
| Opportunity → `O_Total_Selling_Price__c` | **0** |
| `Individual_Booking_Detail__c` records created | **none** |

The €1,500 sits in the field and is worth nothing. No Individual Booking Detail was created, so the per-traveller money never exists, so nothing rolls up.

### Why

The costing engine runs in the planner's own save path, not in a trigger. The package has `sugati.EditCostsController`, `sugati.BookingCostingService`, `sugati.PricingService` and `sugati.SellingPriceDetails`, and **none of them are callable** — `executeAnonymous` on each returns `Type is not visible`. The only invocable Apex the package exposes to Flow is `sugati__BypassSugatiTriggers`, which disables automation rather than running it. There is no supported way to ask Sugati to recost a line.

### Can the app compensate?

Partly, and the answer is instructive. Two follow-up probes:

1. Setting `SC_Selected__c = true` moved `Total_Cost_Records__c` from 0 → 1, so that count is a roll-up filtered on Selected. Totals still 0.
2. Writing the Supplier Cost's `S_SC_Gross_*` / `S_SC_Net_*` fields **directly** (they are plain writable numbers, not formulas) immediately produced:
   - `SB_Total_Gross_Cost_Supplier_Currency__c` → `1500`
   - `SB_Total_Gross_Sell_Price_Booking__c` → `1630.43`
   - Opportunity `S_O_Total_Gross_Sell_Price_Selling__c` → `1630.43`
   - but Opportunity `O_Total_Selling_Price__c` — the headline client price — **still 0**, because that one derives from the Group Member / Individual Booking Detail chain we never created.

(These hand-written totals were reverted to null after the probe, so the test trip does not carry a fake price. The evidence is preserved in snapshot `t7-api-faketotals`.)

So the app *could* fake line and trip cost totals by doing the currency conversion and margin maths itself and writing the result. **It should not.** That is precisely the app computing prices, which decision #6 rules out, and it would still leave the client-facing selling price at zero unless we also hand-built the Individual Booking Detail records per traveller — reimplementing Sugati's costing engine against a managed schema we can't see and that changes on package upgrade.

### What this means for phase 4

The Build tab should **write lines without prices** and leave pricing to the planner. That fits the existing decisions rather than fighting them: decision #6 already says pricing, invoices and Stripe stay in Sugati and the app only writes lines, and the Trip Builder spec's own decision #1 says option lines don't always need their own cost.

The practical shape: the builder lays out the trip in the app, and someone prices it in Sugati's cost editor afterwards. If prices need to come from the app, the options are (a) ask Sugati to expose a global recost method or an invocable action, or (b) build the Build tab's pricing step as an LWC inside Sugati so it goes through the planner's own controller — which reopens decision #3. Worth raising with Sugati support before phase 4 either way.

## Action-by-action: planner half

*To be filled in once the planner steps are done.*

| # | Action | API result | Planner result | Same? |
|---|---|---|---|---|
| 1 | Create priced line | Line complete except `SB_Order__c`; totals 0 | | |
| 2 | Add option | Option Number stamped `1`, no choice record created | | |
| 3 | Change price | Cost field stores the number; **no totals, no IBD, trip total stays 0** | | |
| 4 | Change dates | Nights + at-a-glance update; **title goes stale**; option line not synced | | |
| 5 | 2 → 3 vehicles | Field changes, nothing else moves | | |
| 6 | Journey itinerary | Cannot verify — page renders client-side | | |

## What the Build tab will have to do itself

Carrying forward into phase 4:

1. **Write lines, not prices.** Leave `Supplier_Cost__c` to the planner. The app cannot make a price count without reimplementing Sugati's costing engine.
2. **Set `SB_Order__c`** on every inserted line — `max(order on trip) + 1`.
3. **Own option numbering** — create the `Supplier_Booking_Choice__c`, set option 1 on the base line and increment for each copy. Never rely on Sugati's default.
4. **Never create trips or travellers.** Lines only, onto trips that already exist in Sugati.
5. **Refresh `SB_Itinerary_Title__c` when dates change** — a fix to our own `IWB_Row_Text_Defaults` Flow, not app code (rule 4: business rules live in Salesforce).
6. **Decide what happens to option lines when the base line's dates move.**

## Open questions

| # | Question | Blocked on |
|---|---|---|
| 1 | Will Sugati expose a global recost method or invocable action? If not, does the Build tab's pricing step have to be an LWC (reopening decision #3)? | Sugati support |
| 2 | Does swapping Option Number make a line "included" in planner, pricing and Journey? (spec open question #2) | Planner half |
| 3 | Does the planner keep option lines' dates in sync with the base line? | Planner half |
| 4 | Does the client itinerary pick up API-created lines at all? | Planner half (page renders client-side) |
| 5 | 56 Selected Itinerary Content Category records appeared on the test trip at 04:30 UTC, minutes after the API writes and around when the trip was first opened in Sugati. Are these generated when the trip is opened in the planner? If so the app never needs to create them. | Planner half |

## Appendix — reproducing this

Scripts live in `scripts/phase0/` and read the `iwb` CLI session, so there are no new secrets.

```bash
node scripts/phase0/snapshot.mjs <oppId> <label>   # dump trip + all pricing/itinerary children
node scripts/phase0/diff.mjs <labelA> <labelB>      # field-level before/after
node scripts/phase0/actions.mjs <command> [args]    # the API half
```

Records created by this run:

| Record | Id |
|---|---|
| Trip | `006P100000gA6juIAC` |
| Stay, option 1 (Argentina Residenza) | `a1rP1000014MrcLIAS` (SB-0000009050) |
| Stay, option 2 (Donna Camilla Savelli) | `a1rP1000014MrdxIAC` (SB-0000009051) |
| Supplier Booking Choice | `a1pP10000045JZBIA2` (SBCh-00000013) |
| Transfer (Rome: Airport To Lodging) | `a1rP1000014MrfZIAS` (SB-0000009052) |
| Client Group (API-made) | `a0IP1000005CCP7MAO` |
| Group Member "Phase0 Tester" | `a0jP100000Ku705IAB` |
| Supplier Cost €1,500 | `a1wP1000001hqNlIAI` (SBC-0000000151) |
| Supplier Cost Payment (Sugati-made) | `a1vP100000gd4RpIAI` (SCP-00118) |

Snapshot labels in order: `t0-empty`, `t1-api-stay`, `t2-api-option`, `t3-api-transfer`, `t4-api-dates`, `t5-api-vans`, `p0-before-planner`, `t6-api-cost`.
