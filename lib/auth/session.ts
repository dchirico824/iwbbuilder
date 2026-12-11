/**
 * Who is using the app.
 *
 * This replaces the dev stub that stood in for Google SSO. The chain is now real:
 * Google establishes the email, the email *is* the Salesforce username at IWB, and the
 * per-user JWT exchange (lib/salesforce/jwt.ts) produces a token that acts as that user.
 * Authorisation is Salesforce's: no "IWB Team App Access" permission set, no data.
 *
 * `DEV_LOGIN_AS` still bypasses Google locally so scripts and `next dev` work before the
 * Google OAuth client exists — and it is ignored in production, so a half-configured deploy
 * cannot fall back to acting as someone.
 */

import { redirect } from 'next/navigation'

import { getEnv } from '../env'
import { createClient, type SalesforceClient } from '../salesforce/client'
import { SfAuthError } from '../salesforce/jwt'
import { ROLES, roleFor, type Role, type RoleConfig } from '../config/roles'

export type { Role, RoleConfig }

export interface AppSession {
  /** Google Workspace email, which is also the Salesforce username at IWB. */
  email: string
  salesforceUsername: string
  /** Salesforce user Id (005…), once the JWT exchange has run. */
  salesforceUserId: string
  name: string
  role: Role
  can: RoleConfig['can']
  /** A client already acting as this user. */
  sf: SalesforceClient
}

export class AuthNotConfiguredError extends Error {
  constructor() {
    super(
      'No signed-in user and DEV_LOGIN_AS is not available. Configure Google SSO, or set DEV_LOGIN_AS in development.',
    )
    this.name = 'AuthNotConfiguredError'
  }
}

/**
 * Google email → Salesforce username.
 *
 * At IWB every Salesforce username is the person's @italywithbella.com email, so this is an
 * identity mapping. If one ever diverges, map it here rather than looking it up with an
 * admin token — that would reintroduce exactly the shared-admin access decision #3 removes.
 */
function salesforceUsernameFor(email: string): string {
  return email.toLowerCase()
}

export async function getSession(): Promise<AppSession> {
  const env = getEnv()

  let email: string | undefined
  if (process.env.NODE_ENV !== 'production' && env.DEV_LOGIN_AS) {
    email = env.DEV_LOGIN_AS.toLowerCase()
  } else {
    // Imported lazily: pulling NextAuth into scripts and unit tests is unnecessary weight.
    const { auth } = await import('./auth')
    const session = await auth()
    email = session?.user?.email?.toLowerCase()
  }
  if (!email) redirect('/login')

  const username = salesforceUsernameFor(email)
  const sf = createClient(username)

  try {
    const session = await (await import('../salesforce/jwt')).getSfSession(env, username)
    const [user] = await sf.soql<{ Name: string }>(
      `SELECT Name FROM User WHERE Id = '${session.userId}'`,
    )
    const role = roleFor(username)
    return {
      email,
      salesforceUsername: username,
      salesforceUserId: session.userId,
      name: user?.Name ?? username,
      role,
      can: ROLES[role].can,
      sf,
    }
  } catch (error) {
    // invalid_app_access = authenticated with Google, but no permission set in Salesforce.
    if (error instanceof SfAuthError) console.warn(`[auth] Salesforce session failed: ${error.code}`)
    if (error instanceof SfAuthError) redirect(`/login?error=${encodeURIComponent(error.code)}`)
    throw error
  }
}
