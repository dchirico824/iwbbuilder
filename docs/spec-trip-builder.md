# Trip Builder spec

The **Build** tab of the trip page. Demo: https://claude.ai/artifact/Xa4kGgF8MaLnfFtdwHjMDz

## Problems it solves (from Derek)

| Friction | Answer |
|---|---|
| Building line by line | Template + cities/nights → every day laid out |
| Must know a name to add it | Every line opens all places for that city + component; City picks rail always open |
| Can't judge which hotel | Stars, neighborhood, tags, partner, IWB top pick, "from the call" |
| Recommendations by hand | Sets pre-filled with top picks |
| 200+ lines slow the planner | Build a city's days from the template's city block; live line count |
| Team used to Travefy's look | Client preview (Journey-style) |

## Flow

| Step | Builder does | Sugati |
|---|---|---|
| 1 Start | Read inquiry + call notes, pick template, adjust cities/nights | Questionnaire answers, Sugati template trips |
| 2 Build | Pick from filtered list or drag from City picks | Supplier Booking (Day, Where to go, record type) |
| 3 Preview | Check client view | Journey itinerary |
| Save | Write lines | Supplier Booking + "Add option" copies |

## Line types

| Kind | Components | Sugati |
|---|---|---|
| Priced | Stay, private transfer, experience | `SB_Supplier__c` / `SB_What_to_do__c`; client options via "Add option" copy (Supplier_Booking_Choice + Option Number). Option 1 is included *in practice because only it is priced* — Option Number itself decides nothing, see below |
| Recommendation | Lunch, aperitivo, gelato, walk-in dinner | One line per place |
| Route | Train | Rail line in Research |
| Note | Check out, free time | Check Out / Free Time |
| Researching | Any priced line | TBD suppliers (Hotel/Activity/Transfer – TBD); can't leave Research |

## Library filters (existing fields only)

| Component | Source | Filter |
|---|---|---|
| Stay | Supplier (Hotel / Apartment) | `S_Where_to_go__c`, `S_Rating__c` |
| Transfer | Supplier (Private Car Service) | `S_Where_to_go__c` |
| Experience | Activity with supplier | `WH_Where_to_go__c`, Excursion Categories |
| Lunch / walk-in / aperitivo / gelato | Activity | `WH_Where_to_go__c`, Excursion Categories, `Labels_Tags__c`, `Neighborhood__c` |

## Drag and drop

Place → day joins that component's set (or new line); place → line adds to it; other city refused; reorder within day; move to another day in same city only (cross-city TBD).

## Decisions

| # | Decision |
|---|---|
| 1 | Option lines don't always need their own cost. Stronger than it sounds: an unpriced option is *how* Sugati keeps it out of the trip total (Dec 9 2026 finding below), so pricing a second option makes the trip double-count |
| 2 | Templates = Sugati template trips (Is Template + Template Live); app may save templates but writes them back to Sugati |
| 3 | Standalone app (Build tab), not an LWC (Dec 6) |
| 4 | Pricing stays in Sugati. Phase 0 settled this: a Supplier Cost written via API leaves every total at zero because the per-traveller Individual Booking Detail records are only created by the planner's own save path, which is not callable from outside the package. `lib/salesforce/build-save.ts` enforces it — any price-shaped field in a payload throws |
| 5 | Research flag on a line feeds the booker's My Work |

## Template facts (Nov 27, re-measured Dec 8 2026)

Live templates: 114–335 lines each (Venice/Verona/Milan… 335; Rome/Florence/SMargherita/La Morra 330; Piedmont/Riviera… 313; Rome/Florence/Venice 265; Rome/Cortona/SMargherita 202; Rome/Amalfi 114).

**Not every line belongs to a city.** City-block loading keys off `sugati__SB_Where_to_go__c`, and each real template carries a handful of lines without one — trip-level notes, day summaries, international flights:

| Template | Lines | Without a city |
|---|---|---|
| Venice Verona Milan La Morra Santa Margherita | 335 | 4 |
| Rome Florence Santa Margherita La Morra | 330 | 6 |
| Piedmont Riviera Lucca Florence | 313 | 4 |
| Rome Florence Venice | 265 | 5 |
| Rome Cortona Santa Margherita | 202 | 6 |
| Rome Amalfi | 114 | 1 |
| **Hidden Gems Sample** | **36** | **36 — no line has a city at all** |

Two consequences for the Build tab. Copying a template city block by city block would silently drop the cityless lines, so `loadCitylessLines()` surfaces them separately.

**Decision (Peter, Dec 8 2026): ignore "Hidden Gems Sample Template".** It is hidden from the template picker rather than shown with a "no cities" message. `listLiveTemplates()` offers only templates with at least one line carrying a Where to go, so this generalises to any future template in the same state.

## What decides the "included" option (Dec 9 2026)

Answers open question #2. Tested on `TEST- Option Number included test` (`006P100000gCxKHIA0`),
which is left in place: one hotel slot, two options, Hotel A at €1,000 and Hotel B at €2,000.
Swapping the Option Numbers changed **exactly two fields in the org — the two Option Numbers.**

| Check | Before | After swap | Changed? |
|---|---|---|---|
| Option Numbers | A = 1, B = 2 | A = 2, B = 1 | yes (the write itself) |
| `S_SB_Supplier_Booking_Choice__c` | same group | same group | no |
| `SC_Selected__c` | false / false | false / false | no |
| `SC_Option__c` | 1 / 1 | 1 / 1 | no |
| Line sell price | €1,000 / €2,000 | €1,000 / €2,000 | no |
| `Total_Cost_Records__c` | 0 / 0 | 0 / 0 | no |
| **Trip total** (`Amount`, `S_O_Total_Gross_Sell_Price_Selling__c`) | **3000** | **3000** | **no** |
| Client Group totals | 0 | 0 | no |
| Individual Booking Details | none | none | no |
| Journey | no Supplier Booking field references options; `sugati_journey__Hide_Option_Section__c` unused on all trips | unchanged | no |

### What keeps an option out of the trip total: the absence of cost

There is no "included" field anywhere. `Supplier_Booking_Choice__c` holds only Id, Name and
CurrencyIsoCode — a pure grouping key. `SC_Selected__c` exists, but toggling it moves only
`Total_Cost_Records__c`, a record *count*; no money total changes.

**The trip total sums every line that carries money.** The planner keeps option 2 out of the
total by never pricing it:

- The one real planner-made option group in the org (choice `a1pP1000003whCXIAY`): option 1
  sells at €54.35, **option 2 sells at 0**. Both share the same `SB_Order__c`, so Option
  Number orders the options within one slot — nothing more.
- Org-wide across 6,483 bookings: **no line with Option Number > 1 has ever had a sell price
  above zero.** 84 lines with Option Number = 1 do.

The test trip shows the consequence of ignoring that: with both options priced, the trip
double-counts at €3,000. That state never occurs in real data.

### What this means for the "Make included" button

It would have to **move the money, not the number**: zero the outgoing option's cost, put the
price on the incoming one, and swap Option Numbers for display order.

**The app cannot do that.** Prices written via the API do not price (`docs/phase0-findings.md`)
— Sugati's costing engine is only reachable through the planner's own save path.

That was written before the itinerary itself was tested. The answer turned out to be simpler
and more restrictive than "move the money": see below.

### What the digital itinerary actually uses: creation order (Dec 9 2026)

Tested on the same trip by reloading the client itinerary after each change. The included
option never moved.

| Test | Included stayed | Rules out |
|---|---|---|
| Swap Option Numbers | Argentina | Option Number |
| Make Argentina the **dearest** (€3,000 vs €2,000) | Argentina | lowest price |
| Add a third option that is **cheapest (€500) and Option Number 1**, created last | Argentina | price and Option Number together |

Argentina's only remaining distinction is that it was **created first** (lowest Id).
`SB_Order__c` is null on all of them, and `Supplier_Booking_Choice__c` has no lookup fields at
all, so there is no "included line" pointer to write either.

**Option Number does one real job: it orders the alternatives.** Moving the third option from
Option Number 1 to 5 moved it from first alternative to last, even though it was still by far
the cheapest — so the alternatives sort by Option Number, not by price.

The client view labels the difference signed: `+€1,000.00 per person` when the alternative
costs more, `Save €1,000.00` when it costs less.

The renderer is `sugati_journey.AlternativeOptionsController`. Its body is `(hidden)` managed
package source, which is why this was established by experiment rather than by reading it.

> **Update, Dec 11 2026:** for *unpriced* options the client itinerary does not use creation
> order. It shows, in the day, the option with the **lowest `SB_Order__c`**; options that share an
> Order come out in no fixed order. See "Client itinerary output" at the end. The app now puts
> alternatives one above their slot's Order, so the oldest line is still the included one
> everywhere (Build tab, trip total, client itinerary).

### The rule for the Build tab

**The included option is the oldest line in its choice group, so the app must insert the
included option first and its alternatives afterwards.** Insertion order is the only lever,
and it exists only at creation time.

**Changing which option is included is not reliably possible at all after the lines exist** —
not through the API, and not through the planner either (see "The planner cannot move it"
below). To promote option X through the API you would have to delete every line created
before it and recreate them, which loses:

- **the prices** — the app cannot rewrite them (`docs/phase0-findings.md`), so the promoted
  line would come back unpriced, which is worse than the problem being solved;
- booking stage, assignee, notes, confirmation code and task history on every deleted line,
  destroying real booking state if any line has moved past Research.

So a "Make included" button in the Build tab is not safe to build, and there are no planner
writes to copy because the planner does not make any. **Get the insertion order right the
first time**: insert the option that should be included before any of its alternatives.

If a builder changes their mind later, the honest options are to rebuild that choice group
from scratch while it is still unpriced and unbooked, or to leave the alternative priced and
accept that the client sees the original as included.

### Priced alternatives double-count unless excluded

| Alternative | Client view | Trip `Amount` |
|---|---|---|
| Unpriced (what the planner does) | no difference line | correct |
| Priced | shows `+€X` / `Save €X` | **double-counts** |
| Priced + `sugati__SB_Exclude_From_RSP__c` | difference line still shown | **correct** |

`sugati__SB_Exclude_From_RSP__c` is the flag, confirmed in isolation: setting it on the
alternative took `Amount` from 5,000 to 3,000 — exactly removing that line — while the line
kept its €2,000 sell price. With all alternatives excluded on the three-option version,
`Amount` was 3,000, the included option alone.

**`sugati__SB_Zero_Sell_Price_For_Tour__c` does nothing to `Amount`**, despite the name.

The app *can* write `Exclude_From_RSP` — it is a plain boolean and not caught by the
no-price guard in `lib/salesforce/build-save.ts`. But it cannot create a priced alternative in
the first place, so for app-created options the flag is moot: they are always unpriced, which
is the correct behaviour anyway. The flag matters for options priced afterwards in Sugati.

### The planner cannot move it either (Dec 9 2026)

The decisive test. Using the planner's own **"Make Option Selections"** on the Rome
Accommodation group and selecting Donna Camilla:

- **The itinerary still shows Argentina as included.**
- **Nothing on the trip was written.** Both Supplier Bookings, both Supplier Costs, the choice
  group and the Opportunity all still carry their previous `LastModifiedDate` — the most
  recent write to any of them predates the action. Field history on Supplier Booking and
  Opportunity accounts for every change on this trip, and all of them are ours.
- The only record touched afterwards was `sugati__Trip_Planner_Preference__c`, which holds UI
  state: column widths, row height, sort order, pagination. Nothing about options.

Objects swept and unchanged: Supplier Booking, Supplier Cost, Supplier Booking Choice,
Individual Booking Detail, Price Override, Suggested Supplier Booking, Selected Itinerary
Content Category, Client Group, Trip Price History.

So there are **no writes for the app to reproduce**. Either the selection does not persist, or
"Make Option Selections" is not what sets the included option — plausibly it governs which
options are offered to the client rather than which one is costed in. Either way, the included
option did not move, and creation order has survived every attempt to change it: Option
Number, price, a cheaper newer option, and now the planner's own control.

**Treat creation order as immutable once the lines exist.**

### Sugati renumbers options when one is deleted

Noticed in the field history: deleting the option numbered 5 immediately renumbered the
survivors — Donna Camilla 2 to 1, Argentina 3 to 2 — closing the gap. So Option Number is
maintained by Sugati as a contiguous sequence, and the app should not assume a number it wrote
will still be there after an option is removed.

### Still to confirm by eye

`TEST- Option Number included test` is left in a correctly configured state: Argentina
(created first, included, €3,000) and Donna Camilla (alternative, €2,000,
`Exclude_From_RSP = true`), trip `Amount` = 3,000.

1. Whether the `Save €X` line still renders with `Exclude_From_RSP` set — the flag was applied
   on the last reload but the difference line was not separately confirmed.
2. ~~Whether the Sugati planner offers any way to reassign the included option.~~ **Tested
   Dec 9 2026 — it did not move it, and wrote nothing.** See above.

## Open questions

| # | Question | Owner |
|---|---|---|
| 2 | Does swapping Option Number make that line "included" in planner, pricing and Journey? | **Answered (Dec 9 2026): no.** Included = the oldest line in the choice group. Option Number only orders the alternatives. See below |
| 3 | Option with no cost: show "included" or no price difference? | Derek |
| 4 | ≈295 untagged Rome activities need Excursion Categories | IWB team |
| 5 | Which field orders lines within a day? | **Answered (phase 0).** `sugati__SB_Order__c` — a trip-wide creation counter running 1..N across all days, not restarting per day and not unique (on a 118-line trip the value 1 appears on both day 3 and day 9). The planner assigns it; API inserts leave it null. The app stamps `max+1` in `lib/salesforce/stamping.ts` |
| 6 | Allow day trips across cities? | Derek |

## Decisions (Dec 8 2026)

| # | Decision |
|---|---|
| 5 | **Quality fields are not used for now.** `Quality__c` on Activity and `Quality_Score__c` on Supplier are not read, and the library lists show no grades or "top pick" badges. `qualityScore` has been dropped from the stay query, the `Stay` type and the UI. Star rating (`S_Rating__c`) stays — it is the property's own rating, not a grade IWB assigns |
| 6 | **Templates with no city data are hidden** from the picker rather than shown as unbuildable (see Template facts above) |

## Start step (Dec 9 2026, Build tab step 1)

Shown on the Build tab of a trip with **no lines**, to builders only. Code: `lib/build-layout.ts`
(layout, unit-tested), `createPlannedLines()` in `lib/salesforce/build-save.ts` (write).

| Rule | Why |
|---|---|
| A city block is a **stay**: the template's Accommodation line (city, start day, nights) | Templates park every city's recommendations on day 1, and day trips (Capri, Positano) sit inside the host stay with their own Where to go, so Where to go alone does not give city blocks |
| Days before the first stay are trip-level and keep their day | Day 1 = international flight + recommendation pools |
| A stay's departure day is the next city's arrival day; lines there with the *leaving* city's Where to go (check out, taxi, train) move with the leaving city | So reordering cities keeps each check-out with its own city |
| Fewer nights: keep arrival and departure, drop middle days from the end. More nights: add **empty** days before departure. Never repeat days | Repeating would copy tours and dinners. **Open question for Derek** |
| Removing a city drops its days and its day-1 recommendations; a swapped-in city starts empty | — |
| Dates = trip departure date + (day − 1); a stay's To Date = From + chosen nights; other lines keep the template's length | Sugati computes `SB_Night__c` from the dates (confirmed on the test trip) |
| The template's wording is copied: Itinerary Title, Itinerary Description, At A Glance, Booking Note | On insert Sugati only writes a generic title ("Private Car Service") and none for recommendations |
| Bulk insert (sObject Collections, 100 per call), Order stamped from one `nextOrder` read; included option (oldest line of its choice group) inserted before alternatives, which share its Order | Creation order decides the included option (above); one call per line would exceed a Worker request's subrequest budget |

Tested on `TEST- Build start step` (`006P100000gFFmXIAW`): Rome Amalfi, 114 lines over 9 days,
titles and descriptions kept, nights 3 and 4 computed by Sugati, Research stage set by the IWB Flow.

## Day view and line panel (Dec 9 2026, Build tab step 2)

Code: `lib/day-view.ts` (rows, status, outline; unit-tested), `app/trips/[id]/build/day-view.tsx`,
step 2 functions in `lib/salesforce/build-save.ts`, reads in `lib/salesforce/day-lines.ts`.

| Rule | Detail |
|---|---|
| Rows | Priced (Accommodation, car transfers, Excursion/Tour): one row per option group, oldest line = included. Place types (Lunch Options, Aperitivo Time, Recommendation, Walk In Dinner Options / Dinner Reservation): one row per type per day. Rail, other travel and notes: one row per line |
| Order in a day | From Date, then `SB_Order__c`. Move up/down renumbers the day's rows; all lines of a row share one Order |
| Status | Gold dot when a row is TBD (TBD supplier or no place), or a place row has no gluten-free place while a traveller's Dietary flag mentions gluten/coeliac |
| Include | Resolves the row's TBD line to the place (keeps creation order, so it stays the included one). With no row yet, creates the line |
| + Client option | `addOption` on the included line: created after it, so it is an alternative. No "Make included" (decision 15) |
| Places | One line per ticked place; unticked places are deleted; lines without a place (template text lines) are left alone |
| + Add line | Stay / transfer / experience start on the "– TBD" supplier with Research on; train starts in Research; check out / free time start with a title; lunch / aperitivo / gelato / dinner create nothing until places are ticked |
| Rail | Preferred departure is the line's **From time** (`sugati__S_SB_From_Time__c`, and the text `sugati__SB_From_Time__c`; Morning/Midday/Afternoon presets = 09:00/12:00/15:00, or any time). Class, which has no field, goes in `Booking_Note__c` ("Class: First"). "Queue for the booking team" = `Needs_Research__c` (Peter, Dec 9 2026) |
| Move | Any day (decision 13); dates shift by the same number of days |
| Remove | Deletes the row's lines (recycle bin); every write checks the lines belong to the trip |

Findings: Sugati re-titles new Lunch Options lines "Lunch Options — <city>" on insert (Aperitivo keeps the
title), so place rows show the activity name. The template's lunch/aperitivo/dinner lines point at generic
activities ("Lunch (your choice)") with the places in the description, not one line per place. Rome has
duplicate Activity records (two "Adelaide Ristorante & Salotto").
### Generic meal lines become places (Peter, Dec 9 2026)

"Yes, as long as it doesn't create redundant or duplicative rows." When the Start step lays out a
template (`lib/place-expansion.ts`, run inside `loadTemplateForStart`):

- A **generic** line is a Lunch Options / Lunch Reservation / Aperitivo Time / Walk In Dinner Options /
  Dinner Reservation line whose activity has no `Labels_Tags__c` ("Lunch (your choice)", "Aperitivo Time").
- Its title and description are matched against that city's places tagged for the meal (whole words,
  4+ characters, case and accents ignored), in the order the text names them.
- Duplicate place records (same name) → one, the oldest. A place already on that day → skipped.
- The generic line is **replaced** by its places, and kept only when the text names none.

Rome Amalfi: of 17 generic lines only day 3's aperitivo names places (Latteria Trastevere, Essenza Wine
Bar); the others say "see Recommendations → Rome → Lunch" and are kept as they are.
## City picks rail (Dec 9 2026, Build tab step 3)

Always open beside the day card (`CityPicks` in `app/trips/[id]/build/day-view.tsx`): city select (defaults to
the selected day's city; any city allowed, decision 13), chips Lunch / Aperitivo / Gelato / Walk-in dinner /
Experiences / Stays / Transfers, search, a "From the call" badge (name appears in the call notes) and an
"On Day n" badge (the place is already on those days). Library lists show each place name once (Salesforce
duplicates: the oldest record).

"Add to Day n" on the selected day:

| Component | Result |
|---|---|
| Lunch / aperitivo / gelato / dinner | One more line in that day's row of that type (one line per place). Disabled when the place is already on the day |
| Stay / transfer | Resolves the day's TBD row; else a **client option** of the row's included line (one stay / one car per slot); else a new row |
| Experience | Resolves a TBD tour row; else a **new** line (experiences add up rather than replace each other) |
## Drag and drop (Dec 9 2026, Build tab step 4)

HTML5 drag and drop in `day-view.tsx`; the drops call the same server actions as the buttons.

| Drag | Drop on | Result |
|---|---|---|
| A place (City picks) | A day in the outline, or the day card | Added to that day, by the City picks rules (step 3) |
| A place | A row of the same component | Joins that row: one more place, or a client option of the included stay / transfer / experience |
| A row | Another row of the same day | Reorders the day (`reorderRows`: one Order per row). A row with a From time gets a time between its new neighbours' times (halfway, or 30 min after / before the only timed neighbour), so time order and position agree (decision 12) |
| A row | A day in the outline | Moves to that day, any city (decision 13); dates shift with it |

Within a day rows sort by From Date, then From time when both have one, then Order. A client option added
later now shares its slot's Order instead of taking the next one (`addOption`).
## Client preview (Dec 9 2026, Build tab step 5)

`app/trips/[id]/preview/page.tsx` + `lib/preview.ts` (tested). Read-only; shows only lines with Show in
Itinerary on and Hide In Itinerary Day By Day off, as the client view does.

- Hero: trip name, travellers' first names (or the pax count), dates, nights.
- One section per day with a date column; items in the day view's row order.
- Priced rows: the included option as the main item with its itinerary text; alternatives listed as
  "Alternative <name>" with **no prices or price differences** (decision 16).
- Place rows: "Lunch ideas in Rome" etc., place + neighbourhood (`Neighborhood__c`), grouped by city.
  A generic meal line with no place keeps its own text.
- Trains and other travel: title (route) and From time. Notes: title and text.
- Itinerary HTML is sanitised before rendering (no scripts, styles, iframes, handlers, javascript: links).
## Build failures and the Workers subrequest limit (Dec 9 2026)

Found in Peter's demo: "Build days" made only Day 1, then stopped silently; later an edit failed with
"Too many subrequests by single Worker invocation" (the Workers Free plan allows 50 per request).

| Cause | Fix |
|---|---|
| Live templates still use two **inactive record types**: "Days at Leisure" (16 lines, self-guided walks, hikes, a free day) and "Image" (6, only on the hidden Hidden Gems template). The API refuses an inactive record type, so the batch holding the first such line failed after 200 Day-1 lines had been created | `adaptRecordTypes()` in `templates.ts`: Days at Leisure → **Free Time** (keeping its title and text); inactive types with no replacement are left out |
| Every Salesforce call read the token from KV first (a subrequest each), doubling every request's count | `getSfSession()` keeps the token in memory; KV is read at most once per isolate |
| Reorder, move and set-time updated **one line per request**: a reorder on Day 1 (239 lines on the Venice template) was ~480 subrequests | Bulk `updateMany` (sObject Collections PATCH, 200 per call) |
| A failed build left the lines already created, and the Start panel then disappeared | `createPlannedLines` deletes what the run created if any batch fails (`BuildFailedError` says "nothing was created"); the panels show the real error, including a request that dies |
| A half-built trip could not be restarted | On TEST- trips the day view offers "remove all n lines and start again" (checked on the server from the trip name; lines go to the recycle bin) |

Measured on the Venice Verona Milan La Morra Santa Margherita template (335 lines, 15 days): **10 subrequests**
for the whole build (8 queries, 2 inserts of up to 200), all 335 lines created, every day's count equal to the
template's. Errors from bulk calls now name the real record and field instead of "rolled back".
### Recommendations section (Dec 9 2026)

The demo's Preview looked blank: the trip only had Day 1 lines, and those are the templates' recommendation
pool (every city's places, 237 on the Venice template), which carry **Hide In Itinerary Day By Day = true**.
The preview showed only day-by-day lines, so it had nothing but a one-line "Nothing to show yet."

Now: day by day as before (`buildPreview`, hidden lines excluded), plus a **Recommendations** section
(`buildRecommendations`) for lines with Show in Itinerary on and Hide In Itinerary Day By Day on, grouped by
city, then by the place's first tag ("Milan → Museum"). An empty trip, or one with only recommendations, gets
a clear message saying why and what to do. Venice template: 15 days, 98 day items, 228 places in 61 groups.
## A line's "When": From/To date and time (Dec 9 2026)

Peter: "how do I know or input the date and time (if applicable) of to/from (which is on the Sugati Trip
Planning ui)". The line panel has a **When** section: From date + time, To date + time. Code: `lib/line-times.ts`
(tested), `setLinesWhen` in `build-save.ts`, `saveWhen` action.

| | Field |
|---|---|
| From / To date | `sugati__SB_From_Date__c`, `sugati__SB_To_Date__c` (Date) |
| From / To time | `sugati__S_SB_From_Time__c`, `sugati__S_SB_To_Time__c` (Time, read by the planner; wall-clock "HH:mm", never shifted by a time zone) and the text `sugati__SB_From_Time__c`, `sugati__SB_To_Time__c`, kept in step |

- Times are optional; To may not be before From; a time needs its date. Errors show in the panel and Apply waits.
- Applies to every line of the row (a slot's options share it), in one bulk update.
- **Day and From date stay in step.** Changing the From date moves the line to that day (day = From date − departure
  + 1); moving it with the Day select shifts its dates by the same number of days (existing `moveLines`). Without a
  departure date on the trip, the day is left alone.
- Rows show the time under the title ("09:30 → 11:00"; a date only where it differs from the day, e.g. a stay's
  "→ 5 Oct"); within a day, rows with times sort by From time (decision #12).
- A train's preferred departure is its From time; the Morning / Midday / Afternoon presets set it.
## Internal notes on a line (Dec 10 2026)

From the Trip Planner review (Peter chose "Notes + Transport details"). Sugati's planner shows **Notes**
(`sugati__SB_Notes__c`, long text) as a main-table column and on every type's detail tab; real trips use it on
15% of lines. The line panel has an **Internal notes** box (🔒), saved with Apply; the row shows the first
note on one line, "🔒 Internal: …". Code: `lib/line-notes.ts` (tested), `setLinesNotes` in `build-save.ts`,
`saveNotes` action.

- **Per Sugati line**, as in the planner: a row with several lines (a stay's options, a day's places, up to
  hundreds on a Recommendation row) gets a line picker above one box; ● marks lines that have a note. Only
  changed notes are written, in one bulk update.
- **Never client-facing**: `loadPreviewLines` blanks `notes`, and Preview renders no notes. (In `next dev`,
  React's debug data embeds raw Salesforce responses in every page; production builds don't.)
- Not the client text (`SB_Itinerary_Description__c`) and not the booking team's `Booking_Note__c`.
## Transport details on a line (Dec 10 2026)

Second gap Peter picked. Transfers, trains, ferries, car hire and flights get a **Transport** section in the
line panel, and the row shows "Roma Termini → Firenze S.M. Novella · Ref PDWA4N" or "Milan Malpensa (MXP) →
Newark (EWR) · United Airlines UA19". Code: `lib/line-transport.ts` (tested), `setLinesTransport`,
`saveTransport` / `transportPlaces` / `carriers` actions.

| Panel | Sugati field |
|---|---|
| From | `SB_Departure_Airport_l__c` (lookup `sugati__Airport__c`, which also holds train stations) |
| To | `SB_Arrival_Airport_l__c`, or a city: `S_SB_To_Where_to_go__c` |
| Carrier, Flight no. (flights) | `SB_Carrier__c` (unrestricted picklist: free text + suggestions), `SB_Flight_No__c` (10) |
| Departure / Arrival terminal (flights) | `SB_Departure_Terminal__c`, `SB_Arrival_Terminal__c` |
| Check-in / meeting time | `SB_Check_In_Time__c` (5-char "HH:mm" text: no time zone involved) |
| Booking ref (not flights) | `SB_Booking_Ref__c` (100) |

- What Sugati shows as From/To is two read-only formulas, `S_SB_From/To_Place_Location__c`:
  hotel (`S_SB_From/To_Supplier__c`) › airport/station › city (Where to go / To Where to go). The app sets the
  lookups behind them; picking a station or city on a side clears a hotel there (it would still show), and a
  To city clears the To station. Hotels are shown read-only (set in Sugati). Without a From pick, From shows the
  line's city, like the formula.
- One journey per row: written to every line of the row (a car slot's options), like the When.
- Not built: PNR (4 lines in a year), Class for flights, hotel endpoints. Sugati has duplicate airport records
  ("Malpensa (MXP)" and "Milan Malpensa (MXP)"); the picker lists both, with the IATA code.
- Also: Apply no longer re-saves a line's client title/text unless it was edited (re-saving turned its HTML
  into plain paragraphs), so editing transport or notes can't change the client's text.
### From/To warning (Dec 11 2026)

Trains, transfers and ferries (`FROM_TO_TYPES`; not flights, often client-booked, nor car hire)
warn when an end is missing: an amber "No From" / "No To" / "No From or To" chip on the day row, the
day counts as needing attention, and the panel repeats it (live, as stations are picked) above the
Apply button. From counts as set with a hotel or a station / airport; the city Sugati shows on its
own does not. To counts as set with a hotel, station / airport or city. A warning, never a block.

## Derek's review items (Dec 10 2026)

- **My Work trip filter:** a Trip picker beside the status chips; the stat cards follow it. Drawers past the first 35 rows load on click (`loadBookingDetail`), so long queues stay within Cloudflare's subrequest limit.
- **Drag and drop:** the row moves at once and saves in the background, with a toast when done; a failed save puts the old order back. A drop line shows whether the row lands above or below. Only lines whose Order changes are written. Lines with no From date count as on the day's date, so a hotel no longer always sorts last and saved moves stick. Move up and Move down in the line panel work the same way.
- **Photos and maps:** each line shows the first Sugati Supplier Booking Image, the same images the digital itinerary uses. They are Salesforce Files, served through `/api/line-image/[id]` as the signed-in user. The Maps link uses the activity's Google Maps URL, else its coordinates, else the supplier's, else a search on name and address. Both appear in Build and Preview.
- **City recommendations:** "+ Add all {city} recommendations" in City picks calls the invocable Apex `IWBCityRecommendations`. It creates the same Recommendation lines as the pilot `IWB_Add_City_Recommendations` flow, from `IWB_City_Bundle_Item__mdt` in bundle order. A place already on the trip is skipped, so pressing twice adds nothing, and a place listed under two categories is added once. `IWB_Recommendation_Rows_Park_On_Day_1` parks the lines on day 1. The pilot flow is unchanged.
- **Hotel options:** open the stay row; in the panel's Library, "+ Client option" adds that hotel as another option. Dropping a hotel from City picks onto the stay row does the same. Option 1 stays the included one (#15) and option prices stay internal (#16).
## Fixes before training (Dec 10 2026)

- **Times:** the From/To time boxes are wide enough to show AM/PM. A half-entered time (hours and minutes, no AM/PM) holds no value in the browser, so the box turns red, a message explains why, and Apply stays off until it is finished or cleared.
- **Preview times:** every item with a From time shows it ("3:00–4:00 pm"), not only trains and transfers.
- **Day dropdown:** the Day choice in Position saves with Apply, like every other field, and Cancel discards it.
- **This hotel / tour / transfer:** clicking a stay, tour or car row opens a section at the top of the panel with the included option's name, address, supplier phone, email and website, its internal note, and its editable Title and Client text. Below it are the client choices and the Library. Option prices stay internal.
- **Client wording:** Title and Client text can now be edited on every row with one line to describe, including hotels, tours, cars and single-place restaurant rows. A row of several places keeps each place's own Sugati text. The text is saved only when it was edited, so untouched HTML keeps its formatting.
## New trip from scratch (Dec 10 2026)

Peter lifted the hold on this (Lead auto-convert stays parked). "+ New trip" on the trips page (builders only) opens `/trips/new`:

- **Client:** search existing Contacts by name or email, or add a new one (first name, last name, email, phone). A new client becomes an Account and a Contact; this org has no person accounts.
- **Trip:**
  - **Name:** "{client} - Italy" by default, as the web form names trips.
  - **Dates:** departure and return, or blank while undecided.
  - **Travellers:** adults and children, written to Sugati's Adult/Child fields, from which Sugati works out Pax.
  - **Cities:** stored as "Rome; Florence", the way the web form stores them.
  - **Owner:** the signed-in user by default.
- **Created as:**
  - **Opportunity:** FIT Booking, stage **Presentation Scheduled**, where website trips start (Peter chose this Dec 10; at first it was Enquiry). Nothing fires on that stage by itself, Close Date 90 days out like the web form's trips, Booking Contact = the client.
  - **Group Member:** the client as lead traveller, so the Travelers tab and traveller flags work at once.
  - Then Build opens on the new trip.
- **What fires (checked on TEST- trips, Dec 10):**
  - `IWB_Default_Deposit_Amount` sets the deposit to 500.
  - Sugati's triggers are before-insert field defaults.
  - No email, task, client group or background job.
  - The ATOL workflow rule is inactive.
  - `External_Tour_Booking_With_No_Payment_Expiry_Timer` is managed and meant for tour bookings; no effect was seen.

### Dates required, and Build without a template (Peter, Dec 11 2026)

- New trip: departure and return dates are **required** (they were optional). Build lays days out
  from the departure date.
- Build's start step: besides picking a template, **Start without a template**. The builder adds
  cities in order with nights; "Build days" creates one TBD hotel stay (Accommodation, supplier
  "Hotel – TBD") per city with its dates, back to back from day 1, plus each city's Recommendations
  bundle. Everything else is added on the days. Needs the trip's departure date.

## Client itinerary output (Dec 11 2026)

From the Dec 10 meeting: trips built in the app looked thin in Sugati's client itinerary. Tested on
`006P100000gIMpvIAG` (Peter Test LarsonTEst - Italy) against the live digital itinerary.

### Library text (`lib/itinerary-text.ts`)

Sugati's "Refresh all" copies the place's Itinerary Text (`sugati__Itinerary_Text__c.IT_Message__c`,
Approved, keyed by Supplier / What to do / Transfer Option) into `SB_Itinerary_Description__c`. Hotel
texts carry "Why consider this stay", Highlights and an "Explore the property" link; template copies
carried older text without them. The itinerary uses the line's own text for stays
(`Day_By_Day_Accom_Description_Source__c` = Current on the trip's settings).

- New lines: a stay or tour put on a day ("Include", "+ Client option") gets its place's library
  text; template hotels, tours and city lines (City Info, Free Time, Notes with a library place)
  get it in the Start step (Peter, Dec 11 2026: template "Welcome to" lines carried an old aperitivo
  paragraph; trains, transfers and meal slots keep the template's trip-specific wording); switching a hotel's supplier takes the new hotel's text unless the text
  was edited; each newly ticked place gets its own text.
- **Refresh text from library**: trip-wide (Build tab, under "+ Add line") for **stays and tours
  only** — the library texts for trains, transfers and the lunch / aperitivo slots are generic
  ("Trenitalia…") while the template's are about this trip, so refreshing them would make the
  itinerary worse. Per line from the details card, any type; the card stays open and shows the new
  text.
- **Never over hand-edited text**: `SB_Itinerary_Description__c` has field history. A change more
  than a minute after the line was created (Sugati fills text in the insert's own save) counts as an
  edit — in the app, in the planner, or by an earlier refresh. The trip-wide refresh skips those and
  says how many it kept; the details card asks first. If the history cannot be read, every line with
  text counts as edited.
- **This trip and the library** (Peter, Dec 11 2026): when a builder edits a line's client text,
  the panel asks where it goes: **This trip only** (default) or **This trip and the library**. The
  library choice writes the same HTML to the place's own Itinerary Text (`libraryKey`: a stay's
  supplier, otherwise the transfer option, activity, then supplier; never a fallback, so a tour's
  edit never rewrites its operator's text). It updates the row Build reads (`pickRows`: Approved,
  no language before English, newest), or creates an Approved row on Holiday Type "Generic" when the
  place has none. Not offered for TBD lines or rows of several places. The edit box is plain text,
  so a library text with links or bold headings loses them: the panel warns before saving.
  Apply asks a second time before a library save, naming the place (Peter's Dec 11 review: a
  change for all future trips needs its own confirmation); Cancel saves nothing.

### Grouped recommendation picks

The places ticked for one slot on one day are one slot with options (one Supplier Booking Choice,
option 1 = oldest line, options 2..n in pick order), not one line per place. The Build tab is
unchanged: a place row still lists every place, ticks reflect what is on the day, unticking removes.

How the client itinerary shows it: the included pick in the day with its text, then "N additional
options" listing the others with their text ("Option 2 · Barnum — A hip coffee…"). This does **not**
depend on `Show_Alternative_Options__c`: with it off (as Send pricing sets it) the options still
show in the day; that flag governs the separate Alternative Options section that prices them.

**Which option shows in the day: the lowest Order.** With every option on one Order (what the app and
the planner did), Journey showed option 2 in the day on day 9 and a different pick on day 2 each
time Orders were touched; swapping Option Numbers changed nothing. Giving option 1 a lower Order than
its alternatives made it the one shown, every time. So the app now writes alternatives one above
their slot's Order (`ALTERNATIVE_ORDER_OFFSET` in `lib/salesforce/build-save.ts`) everywhere it sets
Order: + Client option, the Start step, grouped picks, Move up/down and Move to day. Alternatives are
nested under option 1, so their Order places nothing in the day.

Not covered: lines the IWBCityRecommendations Apex creates ("Add the city's bundle") are still one
line per place; that is Salesforce metadata, for a later PR.

### Journey summary (`lib/trip-summary.ts`)

`Itinerary_Configuration__c.Trip_Summary_Content__c` ("Journey Summary" at the top of the
itinerary) was IWB's generic text on every trip. The app writes an overview of the trip instead:

> Your 11-day journey through Italy: 3 nights in Rome, 3 in Florence and 3 in Venice.
> **Day 1 · Tue, 20 April 2027**: Check in for your flights
> **3 nights in Rome**: Donna Camilla Savelli Hotel. Private Rome Guided Driving Tour, … and Private Vatican Tour.
> …
> **Day 11 · Fri, 30 April 2027**: Private water taxi: hotel → Marco Polo Airport

Stays from the included Accommodation lines (city, nights, hotel), each stay's included tours and
excursions, and the first and last day's transfer or first titled line. Written just before Send
itinerary emails, and from "Write trip summary" on Preview. The stored text starts with an invisible
`<!-- iwb-trip-summary:hash -->` marker, so the app can tell its own text from a hand edit: an empty
summary, IWB's default (the `Is_Default__c` configuration's text) or the app's own unchanged text is
replaced; anything else is kept by Send itinerary and replaced from Preview only after the builder
confirms. A trip with no itinerary settings yet is told so; the app never creates them.


## At-a-glance wording (Dec 11 2026)

The client's "At a glance" text (`SB_Itinerary_At_A_Glance__c`) is written by our Apex
`IWBItineraryGlance` (called from `IWBHotelRoomTextTrigger`, before insert/update), not by the
`IWB_Row_*` flows. Lines it manages carry `IWB_At_A_Glance_Managed__c`; text edited by hand turns that
off and is never overwritten. Generic wording on trip `006P100000gIMpvIAG` ("Transfer: Rome.", "Train:
Florence.", "Check out of Check Out Day…") came from its transport and check-out branches:

- **Transfers, trains, flights, boats**: `<type>: <from> → <to>` from the line's own From/To (supplier,
  station or airport; To may be a city), `<type> to <to>` / `<type> from <from>` with one side, plus
  `· departs <time>` from the From time. With no From/To, the line's title ("Taxi: hotel → Roma Termini");
  the trip's city alone is no longer used.
- **Check out**: `Check out of <hotel>.` — the hotel whose stay ends that day (its To date, else Day +
  Nights), included option only; else "Check out of your hotel (in <city>)."
- **Tours and excursions**: before the booking is released, the Meeting point and Guide the builder
  inserted into the client text also show at a glance.
- **Hotels**: unchanged (name, stay, room type when set).
- A line still showing one of the old generic texts counts as managed, so it is rewritten on its next save.

## City Recommendations for trips built from scratch (Dec 11 2026)

The itinerary's Recommendations section lists the trip's "Recommendation" rows (Hide In Itinerary Day
By Day on, parked on Day 1). Templates carry 48–246; trips started from scratch had none, and a city
swapped in at the Start step lost its template city's rows without getting its own.

- Including a **stay** in a city adds that city's bundle (`IWBCityRecommendations`, from
  `IWB_City_Bundle_Item__mdt`; it skips places already on the trip, so a second hotel adds nothing).
- The Start step adds the bundle of each city swapped in for a template city.
- These rows are **not options**: they are a list, not a choice for one slot, so they are not grouped.
- The Build tab leaves them out of the day view and shows only a count. On Day 1 they used to form one
  "place" row of ~200 places that a single Remove deleted: that is how trip `006P100000gIMpvIAG` lost
  its 199 (removed together at 21:54 UTC on Dec 10, six minutes after the Start step).

## New library item from Build (Dec 11 2026, `lib/new-library-item.ts`)

Peter approved after the Dec 11 walkthrough: a builder can add a place the library does not have,
from the line panel's library list ("Not in the library? Add it"). Derek's concern is duplicates:

- While the name is typed, every city is searched for similar names (two longest meaningful words,
  then word overlap ≥ 50%, same city first). Each match has **Use this**, which puts the existing
  record on the row exactly like a library pick.
- The server refuses an exact name (ignoring case, accents, punctuation) in the same city unless the
  builder presses **Add anyway** after seeing it.
- What gets created (existing fields only): stay → Supplier, record type **Lodging**; transfer →
  Supplier, **Transfer**; tour → Activity with its Supplier (pick one from any city, or a new Supplier
  of record type **Activity**); lunch / aperitivo / gelato / dinner → Activity with no supplier, tagged
  with the slot's category in both `sugati__S_WH_Excursion_Categories__c` and `Labels_Tags__c` (plus
  any extra categories ticked, e.g. City Info). New suppliers get `sugati__S_Supplier_Currency__c` EUR.
- Supplier kinds capture phone, email, website, address (`sugati__S_Street__c`) and stars; places and
  tours capture neighborhood, address, phone, website and, for tours, the usual meeting point.
- Client text, if given, becomes the item's library text (Approved Generic Itinerary Text), so the line
  and later trips get it.
- After creating, a priced row includes it (or adds it as a client option); a place row ticks it and
  saves on Apply.

## Day titles (Dec 11 2026)

Sugati has no day object and no day-title field. A day's title is a line of the (existing, until now
unused) Supplier Booking record type **Day Summary**: its Itinerary Title is the title. One per day.

- Build: the day header shows the title with **Add day title** / **Edit title**; without one it shows
  the automatic title (first City Info title, else the city) marked "Automatic". A blank title deletes
  the line.
- The line is created first in the day (Order one below the day's lowest), with the day's date and
  city, Show in Itinerary on and **Hide In Itinerary At A Glance** on. It is not a row in Build, never
  priced, and not in `IWBBookingWork.BOOKABLE`, so it never becomes a booking task.
- The app's client preview shows it as the day's heading.
- **To check by eye after deploy:** how Sugati Journey's day-by-day renders a Day Summary line (it is
  listed as an item at the top of the day; whether Journey uses it as the day heading is not known).
  Checked Dec 11: Journey's day cards show "Day N" and the day's service record-type names only, so
  the title is not on the card. Where it shows inside the day (READ MORE) is still to be seen.
- Hotel and tour options (Peter's Dec 11 review): each option in a row's **Choices** list has
  **Open**, which shows that option's details in the panel (photo, map, library details, client
  text, room type, supplier) and edits it; a banner says which option is shown, with **Back to
  option 1**.
- Slots with several picks (lunch, aperitivo, gelato, walk-in dinner; Peter's Dec 11 review): the
  panel shows the title and client text of the pick the itinerary shows (lowest Order,
  `clientTextLine`) and says which pick that is. Edits, Refresh and "This trip and the library" act
  on that line.
- City info and attractions from the library (Peter's Dec 11 review: Campo de' Fiori is in the
  library but could not be added). **+ Add line → City info or attraction** opens the panel on the
  city's library places with Excursion Category City Info, Attraction or Shopping; **Include**
  creates a **City Info** line with the place and its library text. On an existing City Info line
  **Use this** swaps the place (and text). City picks has a **Sights & city info** chip for the same
  list (up to 800 places; Rome has about 400). **Not in the library? Add it** creates an Attraction.
  City Info lines show as their own row kind (CITY); Free Time and Notes stay notes.
- At a glance (Peter's Dec 11 review: "where can we see and edit itinerary at a glance"): the panel
  shows the line's `SB_Itinerary_At_A_Glance__c` as one editable line (for a multi-pick slot, the
  pick the itinerary shows). Our Apex IWBItineraryGlance writes it automatically and stops managing
  a line once someone writes their own text; clearing it hands it back (the Apex fills it on that
  save).
- **Add photo** (Peter's Dec 11 review). Library photos in the org are Salesforce Files on the
  library record (a hotel's Supplier, a place's or tour's What to do) with a public
  ContentDistribution named "Itinerary Image <ContentDocumentId>"; each trip line has copies as
  Supplier Booking Images (Image Parent Id = the library record), which Build and Journey show.
  The panel's **+ Add photo** (JPG/PNG/WEBP, 10 MB) asks first ("Future trips with X get it too"),
  then, as the user (`/api/library-photo/[lineId]`): creates the File on the library record, its
  ContentDistribution with the library's settings, and a Supplier Booking Image on this line after
  its existing ones. Not offered for TBD lines. Lines already on other trips keep their photos.
- Dates: the outline and the day header show the weekday ("Thu 11 Mar", "Thursday 11 March"), and
  so do the line dates in a row (Peter's Dec 11 review).

## Draft from a call, and Fathom auto-draft (Dec 12 2026)

Peter: "Ultimately it would make sense that the call automatically goes and builds the trip." Derek's earlier "Fathom / AI draft" idea.

**Automatic (Fathom webhook).** A Fathom "new meeting content ready" webhook posts to `/api/fathom/webhook` (open in `middleware.ts`, checked by its signature with `FATHOM_WEBHOOK_SECRET`; a resent delivery id is ignored). `lib/fathom-draft.ts`:

1. Ignore calls not recorded by an `@italywithbella.com` user, and calls with no outside invitee (internal meetings).
2. The transcript comes in the webhook ("Include transcript" on); if not, it is fetched with `FATHOM_API_KEY`.
3. The AI (Claude API, `ANTHROPIC_API_KEY`, `lib/ai/claude.ts`) reads it against the Salesforce Where to Go list and returns cities in order with nights, the date (only a specific agreed date becomes a departure date), travellers, interests, other places and a short summary (`lib/transcript-draft.ts`). Cities that are not in the list are dropped from the plan and shown as "Also mentioned".
4. Acting as the recorder in Salesforce, it looks for open Opportunities whose Booking Contact email is one of the client invitees. It builds only when exactly one has no lines yet and there is a departure date (the trip's own, or the call's specific date, written only when the trip has none). The build is the same as "Start without a template" (`buildBlankTrip` in `lib/salesforce/call-draft.ts`). The call's notes are saved as a completed Task on the trip ("Drafted from call: …").
5. Anything else (no trip, several, trip already has days, no date, no cities, recorder not a builder) goes to **Calls to review**: a list in Cloudflare KV (`fathom:review`, max 50, 30 days, the draft and link only, no transcript), shown on the Build tab of any empty trip. "Use this call" fills the form, "Not a trip call" removes it.

**By hand.** Build tab, empty trip: "Draft from a call" → paste a transcript or notes → the AI fills Start without a template. Nothing is written until Build days; then the call's notes go on the trip as a Task.

**Review the plan before building (Dec 16 2026, Peter, from Derek's audit of the Antonucci build).** After the route is drafted, "Plan the days" sends the call(s) again with Derek's build standard, the sample trip and the library for the route's cities (hotels, experiences, dinner restaurants, under short codes H1/E1/R1 so the AI cannot invent an Id: `lib/salesforce/plan-library.ts`) to the AI (`lib/plan-draft.ts`). It returns every day (Day 1 = departure: outbound flight, arrival transfer, hotels with nights, check-out, trains with stations, lunch options, a first-night dinner, walk-in dinners, city info / aperitivo / free time, one main outing a day), questions with library options, and what it could not place (`lib/trip-plan.ts`). The review shows the sources read, a completion check (empty days, hotel-night gaps or overlaps against the route, no dinner on a first night, too many outings, tours not in the library, trains without stations), the questions (each with "decide later") and the plan by day. "Build this plan" (`lib/salesforce/plan-build.ts`) writes it in one insert: library items with their own supplier and text, Derek's transport defaults, stations from `sugati__Airport__c`, proposed times; an arranged tour not in the library is not written (review task instead); a hotel still to choose is Hotel – TBD (Sugati needs the nights). The review task gets the decisions left for later, each line's to-do, the check's warnings and the call's open items. Checked on TEST- Review the plan check (006P100000gUTHJIA4) with a hand-made plan, Dec 16 2026.

**Derek's demo feedback (Dec 16 2026).** (1) Call lists show only the builder's own calls and this trip's client's; anyone else's are found with "Find a call" (client name, email or title, last 90 days of Fathom), so nobody browses the team's meetings. (2) New trip: when the call gives no exact first day, the dates it gave are shown by the date fields and the return date follows the departure by the drafted nights until the builder sets it. (3) Build tab after New trip from calls: the call picker and transcript box are hidden (a "Use other calls or notes" link brings them back). (4) The planner always picks a library hotel, tour and dinner, and each question's first option is its pick, chosen by default; the completion check is recomputed from the answers. (5) Places mentioned on the call that are on the city list but not on the route (up to 8) add their tours to the library offered, marked "day trips". (6) From a call, "Build this plan" is the one build button; "Build days" becomes a "skip the plan" link.

**Derek's testing, round 2 (Dec 16 2026, Peter).** (1) The plan's library is fetched in five queries for all cities together (one set per city ran "Plan the days" past the Workers subrequest limit). (2) It learns from use: how often the team booked each hotel, item and transfer company in a city (lines of the past two years, TEST trips left out) ranks it first and is shown to the AI as "booked N×"; transfer companies (T codes) come from that usage too, so Venice transfers get the water-taxi company the team books. (3) Not in the library no longer holds anything back: an arranged tour or dinner without a library item is built with the planner's title, Needs Research, and the supplier picked at review or Activity – TBD (this reverses the earlier "no client-facing TBD tours" rule, at Derek's request). Every question has "Other supplier…", and items without a question have "Pick a supplier" (supplier search, all cities). (4) "Change the plan": the builder types changes and the planner returns the whole plan again with them made. (5) Call lists without a search show only client trip calls by title (consultation, itinerary, trip…), not one-on-ones, team or partner meetings. (6) Booking_Note__c is capped at 255 characters (the review task keeps a longer note), and the build's result shows next to Build this plan.

**Several calls, and New trip (Dec 15 2026, Peter: "sometimes a couple calls build the whole trip… select the Fathom calls when going to New Trip").** Recent calls now merge the webhook's list with client calls read straight from Fathom's API (`GET /meetings`, last 30 days, calls the API key's owner can see), so calls show even when the webhook has not delivered them (`lib/fathom-calls.ts`). Calls have tick boxes:
- *New trip:* "From Fathom calls" at the top. "Read these calls" drafts them and fills the client (an existing contact by the first client email, else a new client with that name and email), departure and return dates (when a specific date was agreed), adults, children and cities. Creating the trip opens Build with that draft already in the form (handed over in the browser's session storage, so the calls are not read twice).
- *Build tab:* tick one or more calls, "Build from these calls".
Several calls are read together, oldest first, each headed "Call n of m"; the AI is told the later call wins where they differ. The call notes link every recording; every call used is marked as built on the trip (`fathom:used` in KV) and drops off other trips' lists. "Not a trip call" hides a call everywhere. An empty list says "No Fathom calls yet".

**Derek's build standard, batch 1 (Dec 14 2026).** The standard is in `docs/build-standard.md`. Applied now:
- *Reading the call (section 1):* the AI keeps agreed hotels and tours apart from examples ("a hotel such as…" → `hotelExamples`), ideas not taken up (`optionalExperiences`, to-dos only) and things turned down (`facts.rejected`, in the notes as "do not add"). It also returns rooms and who shares, mobility, dietary needs, occasions, budget, whether we book flights and what the client arranges (`facts`), all in the call notes.
- *Supplier mappings (section 3, `lib/build-defaults.ts`):* a named tour is looked for among the city's default supplier's own saved items first (Rome: Eva Polino; Pompeii anywhere: Morosofi; Bologna: Elena Scheda; Venice: Lucia Bondetti; Sicily: Uncovered Sicily). Not found → Activity – TBD and "Supplier confirmation needed" naming the default. A private transfer leaving Rome uses Stefano Rome Cabs; Naples / Amalfi Coast / Sorrento: Umberto DiMartino; trains: Trenitalia. Others stay TBD.
- *First-night dinners (section 6):* each city's first night gets "Dinner Reservations — <restaurant>" (the one agreed on the call, else Rome: Evo Hosteria, Florence: Vini e Vecchi Sapori, Cortona: Osteria del Teatro, Sorrento: Casa Tua), with the restaurant's library text and "Proposed table reservation, confirmed once your itinerary is agreed. Meals are paid directly at the restaurant." Sugati retitles a new Dinner Reservation and replaces its text, so the app sets both back in one update after the insert. Other cities: "Dinner choice needed".
- *Review task (section 14 flags):* Hotel choice needed (call's examples, then up to 3 saved hotels: Recommended first, then rating; archived duplicates left out), Room selection needed, Supplier confirmation needed, Schedule needed (each tour, transfer, train and dinner), Missing library item, plus the call's open questions, optional ideas and missing rooms / flights / dates.
Checked on TEST- Derek standard check (2) (Dec 14 2026). Known gap: the hotel shortlist does not yet judge style or location (it listed Hilton Rome Airport first because it is labelled Recommended).

**Change, Dec 14 2026 (Peter: "not all Fathom calls should create a trip").** The webhook no longer drafts or builds anything. It only records the call (title, date, client invitees, recorder) and its transcript in KV (`fathom:calls`, `fathom:transcript:<id>`, kept 30 days, Peter OK'd). On an empty trip's Build tab, "Draft from a call" lists **Recent Fathom calls**: calls with this trip's booking contact first, then the builder's own, then the team's; calls already built on another trip are hidden. "Build from this call" runs the AI then and fills the form; Build days creates the lines and the review task and marks the call as used on this trip. "Not a trip call" removes it from the list. The automatic build and "Calls to review" described above are gone. Optional, not built: a word in the Fathom meeting title to opt a call into building on its own.

**Named hotels, tours and travel (Dec 12 2026, Peter: "check the library and if a match use it").** The AI also returns, per city, a hotel named for the stay, named tours and experiences, and how they arrive (train, car, ferry, flight). `lib/call-extras.ts` matches a name to the city's library only when every meaningful word of it is in the item's name ("Vatican tour" → "Private Vatican Tour"; IWB picks win a tie):
- Hotel found → the stay uses it (title and library text) instead of Hotel – TBD. Not found → Hotel – TBD, with "Client named: …" in the Booking Note.
- Tour found → an Excursion line with the library item and its supplier. Not found → Activity – TBD titled with the name, Needs Research on. Tours go on the stay's full days in order (a one-night stay: the arrival day).
- Train / car / ferry → a Rail / Private Road Transfer (TBD) / Ferry line on the arrival day, Needs Research on, the leg in the Booking Note (Sugati renames a new Rail line "Train").
- Flights: kept in the call notes. Build has no flight line type yet; Peter to choose which Sugati type to use.
All lines are written in one insert. Checked on TEST- New trip from app (Dec 12 2026): Casa Mastroianni, Private Vatican Tour (Eva Polino), a TBD pasta class and a Rome → Florence train, then the lines were removed.

**The builder's prompt (Dec 12 2026, Peter: "return a prompt somewhere for the builder to add details or prompt questions about using certain suppliers").** Building from a call (automatically or by hand) adds an open Task on the trip, "Review call draft: <call>", owned by whoever built it (the recorder for Fathom), due today, with the call notes as its description. Each thing to settle is a subtask (`IWB_Parent_Task_Id__c`), so it shows in My tasks and can be ticked off: confirm each library match ("confirm Private Vatican Tour (from the library, for "Vatican tour")"), find what was named but not in the library, pick a hotel for each TBD stay, book each train/transfer/ferry, add each flight, decide on places not on the city list, missing dates or party size, and the AI's open questions from the call (undecided options, budget, mobility). This replaces the completed "Drafted from call" note task.

No new Salesforce fields. Cost: one Claude Opus 5.5 call per transcript, roughly 5–10 cents for an hour-long call.

Open: voice notes (needs a speech-to-text step, e.g. Workers AI Whisper); whether Fathom's webhook covers every consultant's calls (Team plan "shared team recordings").

## Team notes (Dec 15 2026)

- **At a glance for the whole trip:** the Preview tab lists every line's At a glance text day by day (`glanceRows` in `lib/preview.ts`), flags lines with no text or only their title, and lets builders edit a line in place (one paragraph per line of the box). Lines hidden from At a glance and non-included options are left out.
- **New line title:** "+ Add line" for a stay or tour starts titled "Hotel in Rome" / "Private tour in Rome" (`newLineTitle`), and the panel's title box is now at the top, focused on an untitled line. Transfers and trains stay untitled: their At a glance comes from From/To.
- **Tour details once:** when a booker saves a tour's confirmed meeting point, guide or phone, the builder's "Meeting point … Guide …" sentences come out of the client text (`withoutContactSentences`), since the itinerary shows the fields under "Your details". Before release, `IWBItineraryGlance` falls back to the line's Pickup Point and Guide Name fields for At a glance. Client text with `[placeholders]` gets a warning in Build.

## Derek's Dec 17 notes, batch 1: the AI build (Dec 17 2026)

- **No empty client text.** The planner writes `clientText` for every item. Library text always wins; the AI's text is used when the library has none (aperitivo, check out, city info, free time, "Welcome to", tours not in the library, hotels without an approved Itinerary Text). Transport lines take the AI's text, which states the time and journey length. Lines whose text Sugati replaces on insert get it put back. Changing a line's supplier, or "Refresh client text" on a line the library has no text for, now asks the AI for 1–3 plain sentences (`lib/ai-client-text.ts`) instead of leaving it empty; it never writes about a TBD placeholder.
- **Transport components.** `transfer` = Private Road Transfer (NCC car service, a supplier); new `local_transfer` = Transfer record type for a walk or taxi, no supplier, not arranged, so it never takes a car service's photo or text and is not booked; `car_hire` = rental pickup and drop-off.
- **Arrival drivers.** For a transfer from or to an airport, the driver is a transfer company the team uses in the airport's city (MXP/LIN/BGY → Milan), the most-booked one unless the AI already picked one of them (`useAirportDrivers`).
- **Rules enforced after the AI** (`normalisePlan`): Day 1 is the flight out (a plan that lands on Day 1 moves a day later); one general "Aperitivo Time" per city on its first day, before dinner, pointing to Recommendations with no bar names; every day gets a title ("Rome · Vatican Tour", "Travel to Florence"), written as the day's Day Summary line.
- **Planner rules added:** day titles in one style, travel times on every transfer/train/ferry, meals near the hotel in larger cities, things to do and a gelato stop on days without a tour.
- **Journey summary** is written right after "Build this plan" (it was only written after an edit, at Preview or at Send). It still needs the trip's itinerary configuration, which Sugati creates the first time the digital itinerary is opened.

## Derek's Dec 17 notes, batch 2: editing items (Dec 17 2026)

- **+ Add line** has one choice per Sugati component: Private car service (NCC, Private Road Transfer), Walk or taxi (Transfer, no supplier, never booked; shows as a note row), Rental car (Car Hire), Flight, Ferry, Welcome to the city (City Info, "Welcome to <city>"), Time zone change and Note (Notes, or Free Time where the org has no Notes type). Welcome, time zone and walk/taxi lines get a first client text from the AI to edit.
- **Read before adding:** in the library list, click a name to see the full name, all tags and the client text from the library.
- **Photos:** the line panel shows every photo on the line (Supplier Booking Images); ✕ takes one off this trip's line (the library file stays); add by upload or by pasting a copied image.
- **Address and map pin:** "Edit address or map pin" saves on the library place: a tour or place (What to do) keeps Address and Google Maps link; a hotel or supplier keeps its street. Every trip using the place shows it.
- **No supplier:** "Change supplier" offers "No supplier" (still blocked while the line has a price).
- **Save to library for any note line:** a City Info, Free Time or note line with no library item becomes a new City Info item in its city when "This trip and the library" is chosen, so the next trip finds it.
- **At a glance (Apex IWBItineraryGlance):** tours and excursions now show meeting point, guide and contact before release too (guide falls back to the line's driver/guide name). Needs an `sf project deploy` of the class and its test.

## Derek's Dec 17 notes, batch 4: tell the AI what went wrong (Dec 17 2026)

- **"Tell the AI what went wrong"** on the Build tab (above the days) and Preview: the builder writes what pulled wrong; the AI reads every line of the trip, including Recommendations-only lines and client options the Build tab groups, and proposes changes (update title / client text / time, remove a line, move a line to a day) plus general lessons. Nothing changes until the builder ticks and applies. It never changes suppliers or invents places: it says so and leaves that to the builder (`lib/trip-feedback.ts`).
- **Lessons** the builder keeps go in the Salesforce File "IWB AI Lessons" (next to the IWB Build Standard; last 80 kept, newest last; Derek can edit it in Salesforce). Every "Plan the days" reads them (`lib/salesforce/ai-lessons.ts`). Learning from edited trips also continues through "booked N×": the planner prefers what the team actually puts on real trips over the last two years.

### Heard on the call: matching by library text, general ideas, highlighted changes (Peter, Dec 17 2026)

- The planner sees each library item's text, not only its name: the opening of its Approved Itinerary Text (the item's own, else its supplier's) and the words of it that were also said on the call ("mentions: limoncello"). Experiences also show their company ("by Sorrento Vibes"). One extra query reads the texts of all the route's items.
- General "What to do" items with no company (e.g. "Aperitivo Rooftop") are offered as G… codes. A general wish heard on the call (a rooftop bar with mocktails) uses the matching one instead of going to "Heard on the call, not placed". An aperitivo matched this way stays on its day and is that city's aperitivo (no second generic one). Tours, aperitivo, city info and free time can take a G item; built lines link the What to do and take its library text.
- "Change the plan" highlights what changed: new or changed items and retitled days are marked "Updated", and items no longer on a day are listed above the days.

### Progress screen treats (Peter, Dec 17 2026)

Long work (reading a call, planning the days, building) shows an Italian break under the progress ring: an espresso with steam, a gelato, a Negroni with a turning orange slice or a limoncello, with a playful line ("While we pick suppliers, go grab an espresso."). It changes every 7 seconds and starts on a different one each run. Drawn in SVG (components/italian-treats.tsx), animated in CSS, still when the browser asks for reduced motion. Lines are in i18n (`working.treats`).

### "Heard on the call, not placed" is only for real gaps; optional tours are built (Peter, Dec 17 2026)

- The list keeps only what the builder still has to act on (wanted, but no library item). What the client or IWB decided against, skipped or replaced ("Florence dropped", "client prefers Pompeii", Murano skipped) and alternatives not chosen are left out: the prompt says so, and `isDecidedAgainst` removes any the planner still lists.
- A tour mentioned on the call as optional (St Mark's Basilica, Doge's Palace) is built on the day that fits, titled "… (Optional)" for the client, with a booking note and a review-task line to remove it if the client doesn't want it. Plan review marks it "Optional".

## Side bar: edit anything on a line (Derek, Dec 18 2026)

- **Photos on any line.** A line with no library place (Hotel – TBD, a new line, a City Info line) takes a photo too: the File and its Supplier Booking Image sit on the line itself (Image Parent Id = the line). When the line gets a library item (Include, Not in the library → Save it there, a new supplier, a City Info save) the photo moves to it (`adoptLinePhotos`): the File is shared with the library record and the image points at it.
- **Address and map link.** A tour or place keeps both on its What to do; a hotel or supplier keeps its street, and a full Google Maps link's coordinates as its pin (a short maps.app.goo.gl link has none). A note or City Info line with no library item becomes a City Info What to do with them.
- **City Info is its own kind** in "Not in the library? Save it there": a What to do tagged City Info with no supplier (no longer "New attraction"). Attraction is an extra category.
- **The new-item form starts from the line**: title, client text, address, meeting point and phone already typed.
- **"+ New supplier"** in a line's supplier picker creates the supplier (Lodging, Transfer or Activity record type) and puts it on the line. **"Edit contact"** saves a real supplier's phone, email and website in the library.
- **This-trip meeting point and contact** (`sugati__SB_Pickup_Point__c`, `sugati__SB_Phone_No__c`) on every hotel, transfer and tour, TBD or not; the guide name only on tours.
- **At a glance** is a multi-line box (3 lines for hotels); each line is a paragraph in the itinerary.
- Tiles read HOTEL, TRANSFER and CITY INFO instead of STAY, CAR and CITY.
