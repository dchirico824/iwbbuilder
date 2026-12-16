/**
 * Environment, from Cloudflare bindings on Workers and `process.env` everywhere else.
 *
 * Ported from the `phase-1` branch. Workers do not have `process.env` at runtime, so
 * anything that must work in production reads through here rather than touching
 * `process.env` directly.
 */

import { getCloudflareContext } from '@opennextjs/cloudflare'

export interface AppEnv {
  SF_CLIENT_ID: string
  SF_JWT_PRIVATE_KEY: string
  SF_LOGIN_URL: string
  SF_AUDIENCE: string
  SF_API_VERSION: string
  ALLOWED_EMAIL_DOMAIN: string
  /** Dev-only: act as this Salesforce user without signing in through Google. */
  DEV_LOGIN_AS?: string
  SF_TOKENS?: KVLike
  /** Claude API, for "Draft from a call". */
  ANTHROPIC_API_KEY: string
  /** Fathom webhook signing secret (whsec_…) and API key. */
  FATHOM_WEBHOOK_SECRET: string
  FATHOM_API_KEY: string
  /** The IWB Slack app's bot token (xoxb-…), for booking conversation pings. Optional. */
  SLACK_BOT_TOKEN: string
  /** The app's public address, for links in Slack. */
  APP_URL: string
}

/** The slice of KV we use, so tests can pass a Map-backed fake. */
export interface KVLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>
}

/**
 * Local convenience: read the JWT key from the path the `sf` CLI already uses, so a
 * production private key is never copied into a second file. Never taken in production,
 * where the key is a Wrangler secret.
 */
function keyFromDisk(path: string): string {
  if (process.env.NODE_ENV === 'production') return ''
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require('node:fs') as typeof import('node:fs')
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

export function getEnv(): AppEnv {
  let cf: Record<string, unknown> = {}
  try {
    cf = getCloudflareContext().env as unknown as Record<string, unknown>
  } catch {
    // Not inside a Workers request context (tests, build, `next dev`) — fall back below.
  }
  const pick = (key: string) => (cf[key] as string | undefined) ?? process.env[key] ?? ''

  const privateKey =
    pick('SF_JWT_PRIVATE_KEY').replace(/\\n/g, '\n') ||
    (process.env.SF_PRIVATE_KEY_PATH ? keyFromDisk(process.env.SF_PRIVATE_KEY_PATH) : '')

  return {
    SF_CLIENT_ID: pick('SF_CLIENT_ID'),
    SF_JWT_PRIVATE_KEY: privateKey,
    SF_LOGIN_URL: pick('SF_LOGIN_URL') || 'https://italy-with-bella.my.salesforce.com',
    SF_AUDIENCE: pick('SF_AUDIENCE') || 'https://login.salesforce.com',
    SF_API_VERSION: pick('SF_API_VERSION') || 'v68.0',
    ALLOWED_EMAIL_DOMAIN: pick('ALLOWED_EMAIL_DOMAIN') || 'italywithbella.com',
    // SF_USERNAME keeps the existing scripts and integration tests working locally.
    DEV_LOGIN_AS: pick('DEV_LOGIN_AS') || process.env.SF_USERNAME || undefined,
    SF_TOKENS: cf.SF_TOKENS as KVLike | undefined,
    ANTHROPIC_API_KEY: pick('ANTHROPIC_API_KEY'),
    FATHOM_WEBHOOK_SECRET: pick('FATHOM_WEBHOOK_SECRET'),
    FATHOM_API_KEY: pick('FATHOM_API_KEY'),
    SLACK_BOT_TOKEN: pick('SLACK_BOT_TOKEN'),
    APP_URL: pick('APP_URL') || 'https://iwb-team-app.dc-073.workers.dev',
  }
}
