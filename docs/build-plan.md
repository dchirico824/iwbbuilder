# Build plan

Plan board: https://claude.ai/artifact/9GCQzT7WekBffFRqKG1B7c

## Architecture

| Layer | What | Where |
|---|---|---|
| Sign-in | Google SSO | Cloudflare |
| App | My Work, Trips (Build · Bookings · Checklist · Travelers), Suppliers, Ask Bella | Cloudflare Workers (Next.js/OpenNext) |
| Middle | Google email → Salesforce user; acts as that user (JWT) | Worker |
| Rules | Due dates, lanes, gates, completion checks, cancellation | Salesforce Flows / validation |
| Data | Trips, Supplier Booking lines, pricing, invoices, Journey itinerary | Salesforce / Sugati |

The Build tab and the Bookings tab work on the **same Supplier Booking records** — Build creates lines, Bookings moves them through stages. That shared record is why this is one app.

## Status (Dec 8 2026)

| Phase | Status |
|---|---|
| 0 | API half done (`docs/phase0-findings.md`); planner half pending (Peter, in Sugati) |
| 1 | Code done: Google SSO, JWT per user, `/api/me`, roles, i18n. Needs Google OAuth client + Cloudflare to go live |
| 2a | Plan written (`docs/phase2a-plan.md`), awaiting decisions |
| 2b | First cut done: My Work (bookings, checklist, tasks), booking page with stage move, checklist mark-done |

## Phases

| Phase | Scope | Done when |
|---|---|---|
| **0 · Quick test (do first)** | Script (Node or `sf`): via API on a `TEST-` trip, create a Supplier Booking line, make an "Add option" copy, change a price. Compare with a line made in Sugati's planner | Written report: does Sugati's own automation (totals, option numbers, Journey itinerary) fire the same? Does a change (dates, 2→3 vans) update the Journey itinerary live? **Stop and review with Peter before phase 4** |
| 1 · Foundation | Scaffold, Google SSO, Worker JWT to Salesforce, role config, `/me` returns Salesforce user + role | Peter logs in with Google and sees his own Salesforce name and role |
| 2a · Rules (Salesforce) | Stage due-date Flow, auto Booking Complete on service date, lane table + assignment at Contract Signed | Deployed; tested on a `TEST-` trip |
| 2b · Tasks live | My Work queue + booking drawer (from prototype), real reads/writes | Italian-team test user moves Book → Confirm and the due date updates |
| 3 · Merged trip page | Bookings, Checklist, Travelers tabs; research flag; red-flag icons | Builder and booker see the same trip |
| 4 · Build tab | Trip Builder writes lines to Sugati | Per phase 0 findings |
| 5 · Extras | Ask Bella embed, supplier directory on Salesforce data, cancel action, 7-day red-flag report, restaurant batch view | One per session |

## UI references

- Task app prototype (Design canvas): https://claude.ai/artifact/QCtunPbNWENwnfuYh5ifmk
- Trip Builder demo: https://claude.ai/artifact/Xa4kGgF8MaLnfFtdwHjMDz
- Brand: IWB branding per the Trip Builder demo

## Still needed from IWB

| Need | For | From |
|---|---|---|
| Cloudflare account access + `team.italywithbella.com` DNS | Phase 1 deploy | IWB |
| Google OAuth client (IWB Workspace) | Phase 1 SSO | IWB admin |
| Lane list: who books what, by region/type | Phase 2a | IWB / Marianne |
| Supplier confirm lead times, restaurant booking windows | Phase 2a | Italian team |
| Final red-flag values | Phase 3 | Derek |
| Cancellation policy | Phase 5 | IWB owners |
