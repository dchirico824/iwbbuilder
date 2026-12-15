import { redirect } from 'next/navigation'

import { getSession } from '@/lib/auth/session'
import { listTripOwners } from '@/lib/salesforce/new-trip'
import { getStrings } from '@/lib/i18n/server'
import { NewTripForm } from './new-trip-form'
import { getEnv } from '@/lib/env'
import { callsForTrip, usedCalls } from '@/lib/call-queue'
import { recentCalls } from '@/lib/fathom-calls'

export const dynamic = 'force-dynamic'

/** Start a trip from scratch (Dec 10 2026): for clients who did not come through the web form. */
export default async function NewTripPage() {
  const session = await getSession()
  if (!session.can.build) redirect('/')
  const t = (await getStrings()).newTrip
  const env = getEnv()
  const [owners, recorded, used] = await Promise.all([
    listTripOwners(session.sf, { id: session.salesforceUserId, name: session.name }),
    recentCalls({ kv: env.SF_TOKENS, apiKey: env.FATHOM_API_KEY, companyDomain: env.ALLOWED_EMAIL_DOMAIN }),
    usedCalls(env.SF_TOKENS),
  ])
  // Calls not yet built on a trip: mine first, then the team's.
  const calls = callsForTrip(recorded, { id: null, clientEmail: null }, session.salesforceUsername, 10, used).map((call) => ({
    recordingId: call.recordingId,
    title: call.title,
    date: call.date,
    who: call.clientNames.length ? call.clientNames.join(', ') : call.clientEmails.join(', '),
    recordedBy: call.recordedByName ?? call.recordedBy,
    forThisTrip: false,
    mine: call.mine,
  }))
  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="font-display text-3xl text-iwb-green">{t.title}</h1>
      <p className="mt-2 text-sm text-iwb-charcoal/70">{t.hint}</p>
      <NewTripForm owners={owners} me={session.salesforceUserId} calls={calls} />
    </main>
  )
}