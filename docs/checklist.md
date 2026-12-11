# Checklist items at Contract Signed

Peter's assessment (Dec 10 2026) of the 20 checklist templates against the Dec 8 walkthrough, approved on a
decision card ("Yes, build it as planned"), including the template changes in production.

## How it works

- **Templates** are Sugati's checklist Questions (`sugati__Question__c`, category "Checklist Item"). Each one's
  Active flag, Stage, owner and due rule are **edited on the Question in Salesforce, no deploy**:
  - Stage **Booked** → created when the trip enters **Contract Signed**; Stage **Quote** → when it enters
    **Itinerary Approved** (the proposal review, before pricing is sent).
  - Due = Booked / Departure / Return date + "Due Date" days (blank basis: the day the stage is reached).
    Booked date is `sugati__O_Booking_Date__c`, stamped at Contract Signed by
    `IWB_Stamp_Booking_Date_At_Contract_Signed`.
  - Owner = "Assign to user", else the trip owner.
  - **Conditional**: Options (`sugati__Q_Options__c`) = `IWB-IF: restaurant` (a Dinner/Lunch Reservation line),
    `IWB-IF: car hire` (a Car Hire line), `IWB-IF: bike or balloon` (a line whose title or activity mentions bike or
    balloon).
- **Apex** `IWBChecklistGenerator` + trigger `IWBChecklistTrigger` (Opportunity, after update), tests in
  `IWBChecklistGeneratorTest`. Only on the stage change itself (never retroactively); a template already on the
  trip is skipped; items start "Assigned" with the offset stored, as Sugati's own items do. A failure never blocks
  the stage change: the trip owner gets a Task instead.
- **App**: the Checklist tab groups items (overdue / next 30 days / later / done) with owner and due date; roles
  with `editChecklist` tick items done (Complete, Completed By, Completed Date, Task Status), with the shared
  save feedback.

## Templates after the change (production, Dec 10 2026)

Backup of the 20 before: `data/backups/checklist-questions-before-2026-12-10.json`.

| | Template | Owner | Due |
|---|---|---|---|
| Q-0081 | Send travel insurance reminder (Travelex) | Dante | Booked +1 |
| Q-0083 | **Renamed** Traveler details complete (passports, DOBs, allergies, mobility, occasions) | Trip owner | Booked +7 |
| Q-0084 | **Renamed** Send itinerary link / app access to each traveler | Samantha | Booked +7 |
| Q-0085 | Mid-point audit: itinerary vs bookings, record actual costs | Trip owner | Booked +60 |
| Q-0086 | Prep for deep dive: send prep email to client | Samantha | Departure −60 |
| Q-0095 | **New** Collect client-booked items (flights, lodging addresses) | Trip owner | Departure −60 |
| Q-0087 | Send deep dive / final call booking link | Trip owner | Departure −60 |
| Q-0088 | Hold deep dive call with client | Trip owner | Departure −45 |
| Q-0089 | Confirm client paid in full (kept until a dashboard alert replaces it) | Derek | Departure −14 |
| Q-0091 | Final once-over of the trip | Trip owner | Departure −7 |
| Q-0092 | Email client asking for trip photos | Trip owner | Departure −7 |
| Q-0093 | Check trip evaluation feedback, share with team (every client, for now) | Trip owner | Return +7 |
| Q-0094 | Close out trip: on-the-ground expenses + actual costs | Trip owner | Return +14 |
| Q-0096 | **New, if restaurant bookings** Confirm restaurant choices with client | Trip owner | Departure −50 (before the 45-day book-by) |
| Q-0097 | **New, if car hire** Rental car docs (IDP, license front and back, card on file) | Trip owner | Departure −30 |
| Q-0098 | **New, if e-bike or balloon** Heights and weights (e-bike or balloon tour) | Trip owner | Departure −30 |
| Q-0077 | Review proposal against trip-building checklist (Quote, at Itinerary Approved) | Samantha | **+2 days** (was blank) |

**Deactivated**: Q-0075 referral gift, Q-0076 add all client info, Q-0078 send proposal, Q-0079 passport form +
invoice + agreement, Q-0080 client signed review, Q-0082 onboarding info & forms, Q-0090 examine all flights.
"Confirm traveler list & rooming" had no template. Q-0083 was merged-and-renamed rather than deactivated.

Open: the due dates for the three new conditional items (−50, −30, −30) are proposals; trip-evaluation for every
client (Q-0093) and Q-0089 until the dashboard alert exist are kept as defaults.
