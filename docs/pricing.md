# Pricing tab

Decision (Peter, Dec 10 2026, decision card): **"Cost per line, Sugati totals it."** A Pricing tab where each
included line gets its net cost and markup; Sugati adds them up into the trip price; margins stay internal.
This replaces, for this tab, the earlier "the app writes no prices" rule (CLAUDE.md decision #6).

Code: `lib/pricing.ts` (pure, tested), `lib/salesforce/pricing.ts` (reads, `savePrices`, tested),
`app/trips/[id]/pricing/`.

## What is priced

The Build tab's rows, per day: the **included option** of each stay / car / tour slot (the first-created
line of its option group), and each train, ferry and flight line. Places (lunch, aperitivo, gelato, dinner)
and notes are not priced. A slot's client options sit in a collapsed **Options (internal)** list with their
price difference vs the included one (read-only here; decision #16: never shown to the client).

## How it fits Sugati (all checked in the org)

| Step | Who |
|---|---|
| One Manual `sugati__Supplier_Cost__c` per line: `SC_Cost__c` (unit), `SC_Quantity__c`, `SC_Margin__c` (%), `SC_Margin_Type__c` = Percentage, `SC_Supplier_Currency__c`, `CurrencyIsoCode` = trip currency, `SC_Selected__c` = true, `SC_Option__c` = 1, occupancy 1 Adult | App |
| Picks the cost's exchange rate (`SC_Exchange_Rate_Lookup__c`: base = supplier currency, sales = trip currency; rate = supplier units per 1 trip unit, e.g. EUR→USD 0.92) and creates its payment record | Sugati trigger |
| The cost's figures (`S_SC_Net_Cost_*`, `S_SC_Gross_Sell_Price_*`, `S_SC_Profit_*`, supplier and booking currency): net = unit × qty; sell = net × (1 + markup), or net ÷ (1 − margin) on a line whose `SB_Costing_Type__c` is Margin; booking = supplier ÷ rate | App, exactly as Sugati's planner writes them (Sugati computes them in its UI, not in a trigger) |
| Line totals (`S_SB_Total_Net_*` rollups), trip `Amount`, net cost, live margin, margin warning | Sugati |

- **Client Group** (required on a cost): the trip's lead group, else its first group, else the app creates one
  (Name = trip name, account = trip account) and makes it the lead group. 175 of 214 open trips had none.
- **One cost per line**: a line with one cost is edited in place; a line with several (set up in Sugati) is
  shown and left to Sugati; a second cost is never created.
- **Signed trips**: at Contract Signed (or Booked) saving asks for a confirm first, because
  `IWBOpportunityTriggerHandler` built the payment schedule from Amount and moves changes into the final payment.
- **Default markup**: Sugati has none (all 175 Margin records are 0 %, no trip has a target). New lines start
  empty, or with the trip's suggested margin when one is set; "Markup for lines without a price" fills them.
- Sugati moved `TEST- Build start step` from Enquiry to **Quote Pending** when its first cost was added.
- Bulk writes (sObject Collections): a save is about 8 subrequests whatever the number of lines.

## Open questions

- The default markup IWB wants (e.g. 20 %), and whether it differs by component type.
- Pricing client options (alternatives) and the planning fee: not built.
- Flights: priced like any line today; Sugati has `SC_Is_Flight_Cost__c` / `O_Include_Flight_Margin__c` if
  flights should be excluded from margin.
- Per-person vs shared costs (`SC_Type__c`) and travellers count: quantity is entered by hand.
