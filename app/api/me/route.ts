import { NextResponse } from 'next/server'

import { getSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

/**
 * Phase 1's "done when": sign in and see your own Salesforce name, user Id and role.
 *
 * The name and Id come from the JWT exchange acting as *you*, so this endpoint also proves
 * the per-user mapping works end to end rather than just that a token exists.
 */
export async function GET() {
  const session = await getSession()

  return NextResponse.json({
    email: session.email,
    role: session.role,
    can: session.can,
    salesforce: {
      userId: session.salesforceUserId,
      username: session.salesforceUsername,
      name: session.name,
    },
    authMode: process.env.DEV_LOGIN_AS ? 'dev-login-as' : 'google-sso',
  })
}
