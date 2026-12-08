import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface AppEnv {
  SF_CLIENT_ID: string;
  SF_JWT_PRIVATE_KEY: string;
  SF_LOGIN_URL: string;
  SF_AUDIENCE: string;
  SF_API_VERSION: string;
  ALLOWED_EMAIL_DOMAIN: string;
  DEV_LOGIN_AS?: string;
  SF_TOKENS?: KVLike;
}

/** Minimal KV surface we use, so tests can pass a Map-backed fake. */
export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

/** Cloudflare bindings when running on Workers / `next dev` with OpenNext; process.env otherwise. */
export function getEnv(): AppEnv {
  let cf: Record<string, unknown> = {};
  try {
    cf = getCloudflareContext().env as unknown as Record<string, unknown>;
  } catch {
    // not inside a request context (tests, build) — fall back to process.env
  }
  const pick = (k: string) => (cf[k] as string | undefined) ?? process.env[k] ?? "";
  return {
    SF_CLIENT_ID: pick("SF_CLIENT_ID"),
    SF_JWT_PRIVATE_KEY: pick("SF_JWT_PRIVATE_KEY").replace(/\\n/g, "\n"),
    SF_LOGIN_URL: pick("SF_LOGIN_URL") || "https://italy-with-bella.my.salesforce.com",
    SF_AUDIENCE: pick("SF_AUDIENCE") || "https://login.salesforce.com",
    SF_API_VERSION: pick("SF_API_VERSION") || "v67.0",
    ALLOWED_EMAIL_DOMAIN: pick("ALLOWED_EMAIL_DOMAIN") || "italywithbella.com",
    DEV_LOGIN_AS: pick("DEV_LOGIN_AS") || undefined,
    SF_TOKENS: cf.SF_TOKENS as KVLike | undefined,
  };
}
