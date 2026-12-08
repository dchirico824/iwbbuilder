# Roles and views

Assign by **role, not person**. Roles live in a config (role → views, lanes, checklist items) so people can change roles without code changes.

| Role | People (Dec 2026) | Lands on | Sees | Doesn't see |
|---|---|---|---|---|
| Italian team (booker) | Gino, Leo, Giulia, … | My Work: their bookings + research by due date | Booking drawer (stage, partner, know-before-you-book, customization, Slack thread, email partner), whole trip read-only, checklist status | Building, pricing, margins, checklist editing |
| Trip builder | Derek, … | Their trips | Build, Bookings, Checklist, Travelers & flags; flag lines for research | Other builders' queues (unless admin) |
| Liaison / QC | Marianne, Sam | Exceptions: unassigned, overdue, waiting > X days, date conflicts | Everything; reassign, lane coverage | — |
| Insurance & payments | Dante (insurance), Anthony (payments) | My Work filtered to their checklist items / payments | Own items | Building |
| Owner | IWB owners | Dashboard: departing in 7 days + red flags, cancellations, partner response times | Everything | — |

Checklist ownership defaults: trip builder = Opportunity (Trip) owner; insurance → insurance role; final call ("deep dive") → final-call role.

Access: the Salesforce permission set **IWB Team App Access** gates who can use the app (18 active staff as of Dec 7 2026).
