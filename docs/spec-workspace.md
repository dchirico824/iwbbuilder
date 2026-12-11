# My Workspace (homepage)

Dec 9 2026, from Peter's prototype (`italy-with-bella.html`). The homepage is the signed-in designer's
workspace: their open and upcoming trips in three views, each trip with a suggested next step. Display only —
nothing on this page writes to Salesforce, and no business rule lives here (decision #4).

| Piece | Where |
|---|---|
| Page | `app/page.tsx` (server), `app/workspace.tsx` (client) |
| Data | `lib/salesforce/workspace.ts` — 3 queries: trips with stay cities (subquery), their bookings for the deadline alerts, the cached alert config |
| Stage mapping | `lib/workspace/stages.ts` — **proposed**, see below |
| Next step | `lib/workspace/priority.ts` — pure, tested |
| Images | `public/workspace/` — rome, coast, tuscany, venice, map (from the prototype) |

## Which trips

Opportunities owned by the signed-in user, not templates, that are open, or Contract Signed (a closed-won stage)
with the departure still ahead. If the user owns none, the team's 50 most recent such trips, labelled "Recent
trips". Deferred trips show only with the Deferred filter. Destinations are the trip's stay cities in order
(Accommodation lines' Where to go); before any stay exists, the place names in the enquiry's Cities Requested.

## Views

- **Daily Focus**: numbered actions in three groups (Needs attention, Coming up soon, Ready to move forward), and
  "My Trips" with a 7-step progress bar. Each group header is a toggle with the group's count; only
  Needs attention starts open (or the first group with trips, when nothing needs attention). Dec 11 2026, Peter.
- **Journey**: one row per trip with the stage stepper, "Stage n of 7", the suggested action and its reason.
- **Portfolio**: photo cards and the "Our Italy" map with destination chips that set the search.
- Search (name, destinations, context), stage filter, sort (needs attention first, departure, name, stage),
  "X of Y trips". The view is remembered in `localStorage['bella-view']`. A trip opens an overview dialog;
  "Open trip" goes to the Build tab (Bookings for the booking team).

## Next step rules (`priority.ts`)

| Signal | Group | Action |
|---|---|---|
| A deadline alert is raised (`lib/deadline-alerts.ts`, the same alerts as the trip header) | Needs attention | The first alert's message |
| Itinerary Sent / Pricing Sent, stage unchanged 3+ days (`LastStageChangeDate`) | Needs attention | Follow up on itinerary / pricing |
| Departure within 60 days | Coming up soon | Review departure readiness |
| Presentation Scheduled | Coming up soon | Prepare for the presentation |
| Otherwise | Ready to move forward | The journey stage's next step (e.g. Trip Building → Continue designing itinerary) |

Reasons state only what the data shows ("Pricing sent 48 days ago; the stage has not changed since …"); they
never claim, for example, that the client has not replied — the org does not record replies.

## Stage mapping — proposed, to confirm with IWB

| Journey stage | Org StageName |
|---|---|
| 1 Presentation Scheduled | Enquiry, Presentation Scheduled |
| 2 Trip Building | Qualified to buy (Deposit email sent), Decision maker bought in (Deposit paid), Proposal, In Progress |
| 3 Itinerary Sent | Itinerary Sent |
| 4 Itinerary Approved | Itinerary Approved |
| 5 Pricing Sent | Quote Pending, Pricing Sent, Quoted to Client |
| 6 Pricing Approved | — (no org stage yet) |
| 7 Contract Signed | Contract Signed, Tour |
| hidden (filter) | Deferred |
| not shown | Template, and the closed stages (Closed Lost, Booking Cancelled, Enquiry Gone Cold) |
