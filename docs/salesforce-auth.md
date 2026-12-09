# Salesforce auth (JWT bearer)

Set up and verified Dec 7 2026. **No secrets in this file.**

| Item | Value |
|---|---|
| App | External Client App **IWB Team App** (`IWB_Team_App`, Id `0xIP10000000yyfMAA`), Distribution: Local |
| Scopes | `api`, `refresh_token` |
| Flow | JWT Bearer enabled; certificate `CN=iwb-team-app`, expires 6 Dec 2028 |
| Policy | Permitted Users = Admin approved users are pre-authorized |
| Access | Permission set **IWB Team App Access** (`IWB_Team_App_Access`), linked to the app; assigned to active staff only (no site guest / integration users) |
| Login URL / audience | Token endpoint `https://italy-with-bella.my.salesforce.com/services/oauth2/token`, `aud` = `https://login.salesforce.com` |
| CLI alias | `iwb` (user `dc@italywithbella.com`) |

## Secrets (never in the repo)

| Secret | Where |
|---|---|
| Consumer Key | Wrangler secret `SF_CLIENT_ID` (also in Setup → IWB Team App → Settings) |
| Private key (`server.key`) | Wrangler secret `SF_JWT_PRIVATE_KEY`. Local copy kept outside the repo and outside OneDrive |

## Worker flow

1. User signs in with Salesforce (OAuth web server flow, same External Client App). Google SSO is kept but off (`AUTH_PROVIDER=google` turns it on).
2. Worker takes the Salesforce username from `preferred_username` (Google: the verified email).
3. Worker signs a JWT (`iss` = consumer key, `sub` = Salesforce username, `aud` as above, `exp` ≤ 3 min) and exchanges it for an access token.
4. All Salesforce calls run as that user. Cache tokens per user in KV with a short TTL.

## Adding a user

Assign the **IWB Team App Access** permission set. No other step.

## Errors seen during setup

| Error | Cause |
|---|---|
| `invalid client credentials` | Certificate on the app didn't match the private key |
| `invalid_app_access` / not admin approved | Permission set not linked to the app (SetupEntityAccess) or not assigned to the user |
| `client identifier invalid` | Wrong Consumer Key |
