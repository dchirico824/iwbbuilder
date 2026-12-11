# IWB Team App (iwbbuilder)

One web app for Italy With Bella staff: the **task app** (Italian team booking queue, trip builder checklist) and the **Trip Builder**, as one app with role-based views. Salesforce (Sugati package) is the only source of truth.

## Decisions (Dec 6–7 2026) — do not revisit without asking

| # | Decision |
|---|---|
| 1 | Standalone app at `team.italywithbella.com` (not an LWC). Task app + Trip Builder = one app |
| 2 | Hosting: Cloudflare (IWB's account). Google SSO with IWB Workspace accounts |
| 3 | Salesforce access: Worker maps the Google email → Salesforce user and acts as that user via **JWT bearer** (External Client App "IWB Team App") |
| 4 | **Business rules live in Salesforce** (Flows, validation rules). The app is screens only — no due-date math, assignment or gating logic in the app |
| 5 | Italian version: yes. Every UI string goes through i18n from day one (EN first, IT later) |
| 6 | Invoices and Stripe stay in Sugati. **Pricing (changed Dec 10 2026, Peter):** the Pricing tab writes one Manual Supplier Cost per line (cost, qty, markup, currency) and that cost's figures the way Sugati's planner does; Sugati totals the line and the trip. Costs never reach client output. See `docs/pricing.md` |

## Stack

- Next.js (App Router) + TypeScript + Tailwind, deployed to Cloudflare Workers via OpenNext (same pattern as Peter's Culture portal)
- Auth.js (Google) with JWT cookie sessions; Salesforce access tokens cached per user in Cloudflare KV. **No app database** — all business data in Salesforce
- Roles: `lib/config/roles.ts` (draft mapping — IWB users are all System Administrators with no Salesforce role). UI strings: `lib/i18n/`
- Salesforce metadata (Flows, validation rules, fields) in `force-app/`, deployed with `sf project deploy start --target-org iwb`

## Salesforce org

- Org: `https://italy-with-bella.my.salesforce.com` (org ID `00DQH00000NDxY72AL`), CLI alias **`iwb`** (JWT, user `dc@italywithbella.com`)
- **Production-first**: the org is not in live staff use yet; all data is test data. Build and deploy to production.
- See `docs/salesforce-auth.md` for the auth setup.

## Rules

1. Deploy metadata only from the repo with `sf project deploy` — never hand-edit in Setup without adding it to `force-app/`.
2. **Do not create new fields without asking Peter.** Reuse existing Sugati fields first (see `docs/data-model.md` once generated).
3. **Do not modify Sugati package components** (`sugati__*` managed metadata). Add our own Flows/fields alongside.
4. Check whether "Deploy processes and flows as active" is on before deploying active Flows; Apex needs ≥75% coverage.
5. Test records: prefix trip names with `TEST-` so they can be cleaned up before go-live.
6. Never commit secrets: `*.key`, `.dev.vars`, `.env*`. Secrets go in Wrangler (`wrangler secret put`).
7. Plan before code: for each phase, write the plan, get approval, then build. One phase per branch/PR.
8. Keep `docs/` current: when a decision changes, update the doc in the same PR.
9. Build for the 80–90% case; flag edge cases as open questions, don't over-engineer.
10. Before saying done: run tests, and for Salesforce changes, query the org to confirm the result.

## Docs

| File | What |
|---|---|
| `docs/build-plan.md` | Phases 0–5, "done when" for each — **start here** |
| `docs/spec-tasks.md` | Task app: stages, due-date rules, assignment, gaps from the 12/1 meeting |
| `docs/spec-trip-builder.md` | Trip Builder design + decisions |
| `docs/workflow.md` | Trip workflow (Build → Itinerary → Pricing → Contract → Booking) and Send itinerary |
| `docs/checklist.md` | Checklist items at Contract Signed: templates, rules, the Apex generator |
| `docs/pricing.md` | Pricing tab: how costs, markup, exchange rates and Sugati's totals fit |
| `docs/roles.md` | Roles → views → what each role sees |
| `docs/salesforce-auth.md` | External Client App + JWT setup |
| `docs/spec-workspace.md` | My Workspace homepage: views, next-step rules, proposed stage mapping |
| `docs/setup.md` | Run locally, deploy to Cloudflare, Google OAuth client |
