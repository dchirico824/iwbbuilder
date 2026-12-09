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

## Option Number does not decide what is included (Dec 9 2026)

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

### What does decide it: the absence of cost, not a flag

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
— Sugati's costing engine is only reachable through the planner's own save path. So the button
cannot work from the Build tab as designed. Either it becomes a Sugati-side action, or the
Build tab swaps display order only and repricing stays with whoever works the trip in Sugati —
in which case it should not be called "Make included", because it would not be.

### Still to confirm by eye (client-facing views render client-side)

On `TEST- Option Number included test`, currently Donna Camilla (€2,000) = option 1 and
Argentina (€1,000) = option 2, with **both** priced:

1. Digital itinerary (`https://italy-with-bella.my.site.com/digitalitinerary/?id=006P100000gCxKH`) —
   does it mark one as included, and does it show €2,000, €3,000, or a price difference?
2. The Sugati planner — does it show one option as included, and does its price match the 3,000 in the database?
3. Highest value: use the planner's own way of making option 2 included, then diff the trip —
   that gives the exact field writes the button would have to reproduce.

## Open questions

| # | Question | Owner |
|---|---|---|
| 2 | Does swapping Option Number make that line "included" in planner, pricing and Journey? | **Answered (Dec 9 2026): no.** See "Option Number does not decide what is included" below |
| 3 | Option with no cost: show "included" or no price difference? | Derek |
| 4 | ≈295 untagged Rome activities need Excursion Categories | IWB team |
| 5 | Which field orders lines within a day? | **Answered (phase 0).** `sugati__SB_Order__c` — a trip-wide creation counter running 1..N across all days, not restarting per day and not unique (on a 118-line trip the value 1 appears on both day 3 and day 9). The planner assigns it; API inserts leave it null. The app stamps `max+1` in `lib/salesforce/stamping.ts` |
| 6 | Allow day trips across cities? | Derek |

## Decisions (Dec 8 2026)

| # | Decision |
|---|---|
| 5 | **Quality fields are not used for now.** `Quality__c` on Activity and `Quality_Score__c` on Supplier are not read, and the library lists show no grades or "top pick" badges. `qualityScore` has been dropped from the stay query, the `Stay` type and the UI. Star rating (`S_Rating__c`) stays — it is the property's own rating, not a grade IWB assigns |
| 6 | **Templates with no city data are hidden** from the picker rather than shown as unbuildable (see Template facts above) |
