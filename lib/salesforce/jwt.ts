/**
 * Per-user Salesforce JWT bearer auth.
 *
 * Ported from the `phase-1` branch, replacing the single-user JWT this app had. The Worker
 * acts as the *signed-in* Salesforce user (decision #3): `sub` is their username, so every
 * query and write is subject to their own permissions, sharing and field-level security.
 * Nothing runs as a shared admin.
 *
 * A user without the "IWB Team App Access" permission set gets `invalid_app_access` from
 * Salesforce and never reaches any data — the permission set is the real gate, not the app.
 */

import { SignJWT, importPKCS8 } from "jose";
import type { AppEnv, KVLike } from "../env"

export interface SfSession {
  accessToken: string;
  instanceUrl: string;
  userId: string; // 005…
  username: string;
}

export class SfAuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_TTL_SECONDS = 45 * 60; // well under the org session timeout
const memoryCache = new Map<string, { value: SfSession; expires: number }>();

/** JWT bearer claims per Salesforce: iss = consumer key, sub = username, aud = login host, exp ≤ 3 min. */
export function buildClaims(clientId: string, username: string, audience: string, nowSeconds: number) {
  return { iss: clientId, sub: username, aud: audience, exp: nowSeconds + 180 };
}

async function signAssertion(env: AppEnv, username: string): Promise<string> {
  if (!env.SF_CLIENT_ID || !env.SF_JWT_PRIVATE_KEY) {
    throw new SfAuthError("config", "SF_CLIENT_ID / SF_JWT_PRIVATE_KEY are not set");
  }
  const key = await importPKCS8(env.SF_JWT_PRIVATE_KEY, "RS256");
  const c = buildClaims(env.SF_CLIENT_ID, username, env.SF_AUDIENCE, Math.floor(Date.now() / 1000));
  return new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(c.iss)
    .setSubject(c.sub)
    .setAudience(c.aud)
    .setExpirationTime(c.exp)
    .sign(key);
}

/** Exchange a signed assertion for an access token that acts as `username`. */
async function exchange(env: AppEnv, username: string): Promise<SfSession> {
  const assertion = await signAssertion(env, username);
  const res = await fetch(`${env.SF_LOGIN_URL}/services/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const body = (await res.json()) as Record<string, string>;
  if (!res.ok) {
    // invalid_app_access = user lacks the "IWB Team App Access" permission set
    throw new SfAuthError(body.error ?? "token_error", body.error_description ?? "Salesforce login failed");
  }
  const userId = (body.id ?? "").split("/").pop() ?? "";
  return { accessToken: body.access_token, instanceUrl: body.instance_url, userId, username };
}

/**
 * Cached per user in memory, backed by KV in production.
 *
 * Memory first, always. Every Salesforce call asks for the session, and on Workers each KV
 * read is a subrequest: reading KV on every call doubled a request's subrequests and broke
 * large builds on the Free plan's 50-subrequest limit (Dec 9 2026). Now KV is read at most
 * once per isolate per token, only when memory has nothing.
 */
export async function getSfSession(env: AppEnv, username: string, kv?: KVLike): Promise<SfSession> {
  const key = `sf:${username.toLowerCase()}`;
  const store = kv ?? env.SF_TOKENS;
  const cached = memoryCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (store) {
    const hit = await store.get(key);
    if (hit) {
      const session = JSON.parse(hit) as SfSession;
      // KV's TTL bounds the token's age; hold it in memory only briefly on top of that.
      memoryCache.set(key, { value: session, expires: Date.now() + 5 * 60 * 1000 });
      return session;
    }
  }
  const session = await exchange(env, username);
  memoryCache.set(key, { value: session, expires: Date.now() + TOKEN_TTL_SECONDS * 1000 });
  if (store) await store.put(key, JSON.stringify(session), { expirationTtl: TOKEN_TTL_SECONDS });
  return session;
}

export async function clearSfSession(env: AppEnv, username: string): Promise<void> {
  const key = `sf:${username.toLowerCase()}`;
  memoryCache.delete(key);
  // KV entries expire on their own; a stale token triggers a re-login in the client.
  if (env.SF_TOKENS) await env.SF_TOKENS.put(key, "", { expirationTtl: 60 });
}
