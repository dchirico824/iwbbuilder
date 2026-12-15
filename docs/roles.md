# Roles and views

Assign by **role, not person**. Roles live in a config (role → views, lanes, checklist items) so people can change roles without code changes.

| Role | People (Dec 2026) | Lands on | Sees | Doesn't see |
|---|---|---|---|---|
| Italian team (booker) | Gino, Leo, Giulia, … | My Work: their bookings + research by due date | Booking drawer (stage, partner, know-before-you-book, customization, conversation with Slack pings, email partner), whole trip read-only, checklist status | Building, pricing, margins, checklist editing |
| Trip builder | Derek, … | Their trips | Build, Bookings, Checklist, Travelers & flags; flag lines for research | Other builders' queues (unless admin) |
| Liaison / QC | Marianne, Sam | Exceptions: unassigned, overdue, waiting > X days, date conflicts | Everything; reassign (drawer, Bookings tab, team load table; built Dec 11 2026), lane coverage | — |
| Insurance & payments | Dante (insurance), Anthony (payments) | My Work filtered to their checklist items / payments | Own items | Building |
| Owner | IWB owners | Dashboard: departing in 7 days + red flags, cancellations, partner response times | Everything | — |

Checklist ownership defaults: trip builder = Opportunity (Trip) owner; insurance → insurance role; final call ("deep dive") → final-call role.

Language (Dec 11 2026): an **EN | IT** switch in the top bar, per person, kept in the `iwb_locale` cookie (every IWB user is en_US in Salesforce, so no Salesforce field is used). Until someone picks, the booking team start in Italian and every other role in English. Code: `lib/i18n/` (`getStrings()` on the server, `useStrings()` in client components).

Access: the Salesforce permission set **IWB Team App Access** gates who can use the app (18 active staff as of Dec 7 2026).

## Phase 3 — merged trip page (built Dec 9 2026)

`app/trips/[id]/` with five tabs: Build, Bookings, Checklist, Travelers, Preview. The header,
the tabs and the red flags are **identical for every role** — that is phase 3's "done when",
that a builder and a booker see the same trip. What differs is what each can *do*.

| Capability | Builder / liaison / owner | Booker |
|---|---|---|
| See every tab, header, red flags | yes | yes |
| Flag a line for research | yes | no — static marker only |
| Edit the checklist | no (Sugati owns completion) | no |
| See pricing or margins | not on this page | not on this page |

The research flag is enforced in the **server action**, not just hidden in the UI: a booker
calling `toggleResearch` directly is refused. Hiding a control is a UI nicety; refusing the
write is the actual rule.

Pricing is absent from the trip page entirely rather than conditionally hidden. Bookers must
not see margins (this file), and a field that is never read cannot leak through a future
refactor.
