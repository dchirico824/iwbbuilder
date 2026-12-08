import { NextResponse } from 'next/server'

import { getSession } from '@/lib/auth/session'
import { createClient, soqlString } from '@/lib/salesforce/client'

export const dynamic = 'force-dynamic'

/**
 * Phase 1's "done when": log in and see your own Salesforce name and role.
 * The session half is still the dev stub; the Salesforce half is real.
 */
export async function GET() {
  const session = await getSession()

  const [user] = await createClient().soql<{ Id: string; Name: string; Username: string }>(
    `SELECT Id, Name, Username FROM User WHERE Username = ${soqlString(session.salesforceUsername)}`,
  )

  return NextResponse.json({
    email: session.email,
    role: session.role,
    salesforce: user ?? null,
    authMode: process.env.NODE_ENV === 'development' ? 'dev-stub' : 'sso',
  })
}
