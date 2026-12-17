# Trip workflow and Send itinerary

Peter (Dec 10 2026): "the trip builders will build the trip > send Itinerary > once the itinerary is approved
they will move to pricing > then pricing is sent and when the customer approves the pricing/invoice and signs
the contract it moves to the checklist items and booking tasks".

Every trip tab shows the steps, with the current one from StageName (`lib/workflow.ts`, tested) and its button:

| Step | StageName | Button |
|---|---|---|
| Build | Enquiry, Presentation Scheduled, Qualified…, Decision maker…, In Progress | Send itinerary |
| Itinerary sent | Itinerary Sent | Client approved itinerary (→ Itinerary Approved); Resend itinerary |
| Itinerary approved | Itinerary Approved | Go to Pricing |
| Pricing | Quote Pending | Send pricing (coming next) |
| Pricing sent | Pricing Sent, Quoted to Client | (contract and payment go out from Salesforce: Send Contract & Payment) |
| Contract signed / Booking | Contract Signed / Booked, Tour | Open Bookings |

Other stages (Deferred, lost, gone cold, Template) show no steps. Pricing shows a gentle notice before the
itinerary is approved, and stays usable.

## Send itinerary

`lib/salesforce/workflow.ts` `sendItinerary`, from the bar on any tab:
- **Recipient**: the trip's Booking Contact (`sugati__O_Booking_Contact__c`), as the org's email buttons use;
  shown in the panel, and confirmed in a dialog before sending; the server checks it is still the same contact.
- **Sent the way the org's flows send** (`IWB_Send_Planning_Fee_Email`, `IWB_Send_Contract_And_Payment`): the
  standard Send Email action (`emailSimple`), **as the signed-in user** (from their Salesforce email), to the
  contact, related to the trip, `logEmailOnSend` so it is an activity on the trip. Subject and message are
  prefilled in IWB's voice with the digital itinerary link, and editable.
- **Test mode**, the same rule as those flows: in production only addresses containing `+livetest` are sent
  to (`CLIENT_EMAIL_TEST_MODE` in `lib/workflow.ts`; turn off together with the flows at go-live).
- **Price hidden**: the digital itinerary's settings (`sugati_journey__Itinerary_Configuration__c`, one per
  trip, linked from the Opportunity) get `Show_Pricing__c = false` before sending. The site creates that record
  the first time the link is opened (as the Digital Itinerary Site Guest User, with IWB's defaults, pricing
  already off), so the panel asks to open the itinerary once if the trip has none; the app doesn't create it.
- **Journey summary**: just before the email, the trip's overview is written to the itinerary's
  `Trip_Summary_Content__c` (docs/spec-trip-builder.md, "Journey summary"), unless someone edited it by
  hand. It never blocks the send.
- Then the trip moves to **Itinerary Sent** (never backwards).

## Quote Pending

Sugati's org setting `sugati__Sugati_Stage_Name_Mapping__c` maps its internal "Quote pending" to our stage.
Tested on `TEST- Build start step`: Sugati moves a trip **from Enquiry** to Quote Pending when it gets its first
cost; at Itinerary Approved, neither a new cost nor an edit moves it. In this workflow pricing starts after
approval, so nothing to change; Quote Pending reads as the Pricing step.

## Save feedback (Dec 10 2026)

Peter: "it was hard to tell if it committed … a nice buffering icon to indicate if the system is working".
One pattern for every save, send and stage change (`components/working.tsx`, timing in `lib/working.ts`, tested):
- While work runs: the page below the top bar dims and blurs with the brand spinner and what is happening
  ("Saving prices…", "Sending itinerary…", "Updating stage…"). Shown only after 250 ms, then kept at least
  400 ms; one action at a time (double clicks ignored); pulses instead of spinning with reduced motion.
- Then a toast, bottom right: green ✓ (fades after 4 s), or red with the error (stays until dismissed).
- Pricing: "● Unsaved changes · Save prices (n)" with an apricot ring while there are changes; after saving,
  "✓ 1 price saved · Trip price $…" and the button turns back to full dark green "Saved ✓" / "All prices saved"
  (before, a disabled button faded to 50 %, which read as "nothing happened"). Leaving the page with unsaved
  prices asks first.
- Used by: Pricing save; every Build tab edit (line panel Apply, add / remove / move / reorder lines, places);
  Create lines from a template; Send itinerary; Client approved itinerary; Bookings drawer stage and note;
  research toggle. Switching trip tabs shows the spinner while the tab loads.
## Send pricing (Dec 10 2026)

Peter: "from this page when I added pricing how would I send the itinerary". `sendPricing` in
`lib/salesforce/workflow.ts`, same pattern as Send itinerary (Booking Contact, confirm, Send Email action as the user,
logged, +livetest test mode):
- **Where**: a "Send pricing" button on the Pricing tab (by the totals; "Save prices first" while there are unsaved
  changes; asks first when lines are still unpriced), and in the workflow bar from Itinerary Sent through Pricing
  Sent ("Resend pricing"). Before the client approved the itinerary it asks first.
- **Price on the itinerary, client-safe**: `Show_Pricing__c = true` and `Show_Alternative_Options__c = false`. Checked
  on the live site: with pricing on, the client sees only the trip price (IWB's `Pricing_Display_Mode__c`: per
  person on 138 trips, "summary" shows "Total Price"); the Alternative Options section is the one that prices each
  option, so it is switched off (#16). No line costs or margins are shown. The display mode is left as IWB set it;
  per person shows $0 when the trip has no travellers (`sugati__O_Pax__c`), and the panel warns about that.
- Refuses without a Sugati trip price (Amount). Then the trip moves to **Pricing Sent** (never backwards).
### Journey summary: filled once the itinerary settings exist (Peter, Dec 17 2026)

"Your Journey" on the digital itinerary is the trip's Itinerary Configuration `Trip_Summary_Content__c`. Sugati creates that record only when the itinerary link is first opened, copying the default configuration's summary, which has been blank since Dec 15 (IC-0167). The app's write right after a build is skipped when the record doesn't exist yet. Since Dec 17 every trip page load checks (one read) for settings with a blank or default summary and writes the app's summary then. A hand-edited summary is never replaced.

### Day photos on the digital itinerary (Peter, Dec 17 2026)

Journey shows each day with the photo of its first item that has one (often a car or water taxi), unless the itinerary settings' `sugati_journey__Day_Cover_Image_JSON__c` ({"day_1": "<public file link>", …}) names one. Every trip page load (after the settings exist) fills it from the day's visible, included lines: a tour first, then other activities (City Info), then the hotel, then meals and notes (check-out), transport only if nothing else. Links are the photo's ContentDistribution public link; a photo without one is skipped. A day whose cover is not one of the trip's line photos was picked by hand in Sugati and is kept. No photo is used on two days: a day takes its best item's first unused photo (up to 4 per line), then the next item's; it repeats only when every photo it has is already used.
