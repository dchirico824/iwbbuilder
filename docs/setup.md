# Run and deploy

## Local

```powershell
npm install
copy .dev.vars.example .dev.vars   # fill in; never commit
npm run dev                         # http://localhost:3000
```

Without Google credentials yet, set `DEV_LOGIN_AS=dc@italywithbella.com` in `.dev.vars` to skip Google and act as that Salesforce user (dev only; ignored in production). Put the same line in `.env.local` too, so the middleware sees it.

`SF_JWT_PRIVATE_KEY`: the contents of `C:\Users\peter\iwb-keys\server.key` on one line:

```powershell
(Get-Content C:\Users\peter\iwb-keys\server.key -Raw) -replace "`r?`n", "\n"
```

Checks: `npm test`, `npm run typecheck`, `npm run build`.

## Phase 1 "done when"

Sign in → `/api/me` returns your Salesforce name, user Id and role.

## Cloudflare (needs IWB's account)

```powershell
npx wrangler login
npx wrangler kv namespace create SF_TOKENS        # paste id into wrangler.jsonc
npx wrangler secret put AUTH_SECRET               # npx auth secret
npx wrangler secret put AUTH_GOOGLE_ID
npx wrangler secret put AUTH_GOOGLE_SECRET
npx wrangler secret put SF_CLIENT_ID
Get-Content C:\Users\peter\iwb-keys\server.key -Raw | npx wrangler secret put SF_JWT_PRIVATE_KEY
npm run deploy
```

Then add the custom domain `team.italywithbella.com` to the Worker (Workers → Settings → Domains).

## Google OAuth client (IWB Google Workspace admin)

Google Cloud console → APIs & Services → Credentials → Create OAuth client ID → Web application.

| Setting | Value |
|---|---|
| Authorized JavaScript origins | `https://team.italywithbella.com`, `http://localhost:3000` |
| Authorized redirect URIs | `https://team.italywithbella.com/api/auth/callback/google`, `http://localhost:3000/api/auth/callback/google` |
| OAuth consent screen | Internal (IWB Workspace only) |

## Who can sign in

Google: `@italywithbella.com` accounts. Salesforce: users with the **IWB Team App Access** permission set — everyone else sees "no access" on the login page.
