/**
 * Who is using the app.
 *
 * Google SSO is decision #2 and is NOT built yet — the IWB Workspace OAuth client is still
 * on the "needed from IWB" list in docs/build-plan.md. This module is the single seam where
 * it lands: when the OAuth client arrives, `getSession` starts reading a Cloudflare KV
 * session cookie and resolving the Google email to a Salesforce user, and nothing that
 * imports it has to change.
 *
 * Until then it returns a dev user, and refuses to do so outside development so a half-built
 * auth path can never reach production.
 */

import { credentialsFromEnv } from '@/lib/salesforce/auth'

export interface AppSession {
  /** Google Workspace email. */
  email: string
  /** Salesforce username the Worker acts as. */
  salesforceUsername: string
  /** Role from docs/roles.md. Drives which views are shown. */
  role: AppRole
}

export type AppRole = 'booker' | 'builder' | 'liaison' | 'insurance' | 'payments' | 'owner'

export class AuthNotConfiguredError extends Error {
  constructor() {
    super(
      'Google SSO is not configured and dev auth is only allowed in development. Set GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET, or run with NODE_ENV=development.',
    )
    this.name = 'AuthNotConfiguredError'
  }
}

function devSession(): AppSession {
  const { subject } = credentialsFromEnv()
  return {
    email: process.env.DEV_USER_EMAIL ?? subject,
    salesforceUsername: subject,
    // Builder is the role that sees the Build tab, which is what phase 4 is about.
    role: (process.env.DEV_USER_ROLE as AppRole) ?? 'builder',
  }
}

export async function getSession(): Promise<AppSession> {
  // TODO(phase 1): read the KV-backed session cookie, verify it, map email -> Salesforce user.
  if (process.env.NODE_ENV === 'development') return devSession()
  throw new AuthNotConfiguredError()
}
