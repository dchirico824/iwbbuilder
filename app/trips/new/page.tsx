import { redirect } from 'next/navigation'

import { getSession } from '@/lib/auth/session'
import { listTripOwners } from '@/lib/salesforce/new-trip'
import { getStrings } from '@/lib/i18n/server'
import { NewTripForm } from './new-trip-form'

export const dynamic = 'force-dynamic'

/** Start a trip from scratch (Dec 10 2026): for clients who did not come through the web form. */
export default async function NewTripPage() {
  const session = await getSession()
  if (!session.can.build) redirect('/')
  const t = (await getStrings()).newTrip
  const owners = await listTripOwners(session.sf, { id: session.salesforceUserId, name: session.name })
  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="font-display text-3xl text-iwb-green">{t.title}</h1>
      <p className="mt-2 text-sm text-iwb-charcoal/70">{t.hint}</p>
      <NewTripForm owners={owners} me={session.salesforceUserId} />
    </main>
  )
}