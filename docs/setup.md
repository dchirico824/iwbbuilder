# Run and deploy

Ported from the `phase-1` branch and adapted to this repo's layout (`app/`, `lib/` at the
root rather than `src/`).

## Local

```powershell
npm install
copy .dev.vars.example .dev.vars   # fill in; never commit (rule 6)
npm run dev                         # http://localhost:3100 or :3000
```

**There is no Google OAuth client yet** — it is still owed by the IWB Workspace admin. Until
there is one, set `DEV_LOGIN_AS=dc@italywithbella.com` to skip Google and act as that
Salesforce user. Put it in `.env.local` as well as `.dev.vars`, because the middleware reads
`process.env` directly. It is ignored in production, so a deploy missing its Google
credentials fails closed at the login page rather than letting anyone in.

`SF_JWT_PRIVATE_KEY` is the JWT key as one line:

```powershell
(Get-Content C:\Users\peter\iwb-keys\server.key -Raw) -replace "`r?`n", "\n"
```

In development you can skip that and point at the key the `sf` CLI already uses, so a
production private key is never copied into a second file:

```
SF_PRIVATE_KEY_PATH=C:/Users/peter/iwb-keys/server.key
```

Checks: `npm test`, `npm run typecheck`. Org-backed tests: `SF_INTEGRATION=1 npx vitest run
lib/salesforce/integration.test.ts`.

## Phase 1 "done when"

Sign in → `/api/me` returns your Salesforce name, user Id, role and capabilities.

## Cloudflare (needs IWB's account)

```powershell
npx wrangler login
npx wrangler kv namespace create SF_TOKENS        # paste the id into wrangler.jsonc
npx wrangler secret put AUTH_SECRET               # npx auth secret
npx wrangler secret put AUTH_SALESFORCE_ID        # IWB Team App consumer key
npx wrangler secret put AUTH_SALESFORCE_SECRET    # IWB Team App consumer secret
npx wrangler secret put SF_CLIENT_ID              # same consumer key (JWT iss)
Get-Content C:\Users\peter\iwb-keys\server.key -Raw | npx wrangler secret put SF_JWT_PRIVATE_KEY
npm run deploy
```

`wrangler.jsonc` declares `team.italywithbella.com` as a Custom Domain, so the deploy creates
the DNS record and certificate itself (the `italywithbella.com` zone must be on the same
Cloudflare account).

## Sign-in (decision #5, Dec 8)

Sign-in is a **Salesforce login** through the IWB Team App External Client App while every
staff member has a licence. Google SSO below is kept in the code and switched on later with
`AUTH_PROVIDER=google` in `wrangler.jsonc`.

| External Client App → OAuth settings | Value |
|---|---|
| Callback URL | `https://team.italywithbella.com/api/auth/callback/salesforce` and `http://localhost:3000/api/auth/callback/salesforce` |
| Scopes | add `openid`, `profile`, `email` to the existing `api`, `refresh_token` (confirmed missing in production, Dec 9) |
| Flows | Authorization Code (web server) on, alongside JWT Bearer |
| Require secret for Web Server Flow | on |

`wrangler.jsonc` ships with `"id": "REPLACE_WITH_KV_ID"` — the KV namespace does not exist
yet, so a deploy will fail until it is created and the id pasted in.

## Google OAuth client (IWB Google Workspace admin) — still outstanding

Google Cloud console → APIs & Services → Credentials → Create OAuth client ID → Web
application.

| Setting | Value |
|---|---|
| Authorized JavaScript origins | `https://team.italywithbella.com`, `http://localhost:3000` |
| Authorized redirect URIs | `https://team.italywithbella.com/api/auth/callback/google`, `http://localhost:3000/api/auth/callback/google` |
| OAuth consent screen | Internal (IWB Workspace only) |

## Who can sign in

**Google** gates identity: verified `@italywithbella.com` accounts only, enforced server-side
in the `signIn` callback rather than trusting the `hd` hint.

**Salesforce gates data**, and it is the real gate. Every request acts as the signed-in user
through the per-user JWT exchange, so a user without the **IWB Team App Access** permission
set authenticates with Google and still reaches nothing — Salesforce returns
`invalid_app_access` and the login page explains it. The app never holds a shared admin
connection (decision #3).
