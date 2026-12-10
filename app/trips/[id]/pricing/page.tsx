import { notFound } from 'next/navigation'

import { getSession } from '@/lib/auth/session'
import { strings } from '@/lib/i18n'
import { pricingDays } from '@/lib/pricing'
import { loadDayLines } from '@/lib/salesforce/day-lines'
import { loadLineCosts, loadLinePricingInfo, loadRates, loadTripPricing } from '@/lib/salesforce/pricing'
import { PricingView } from './pricing-view'

export const dynamic = 'force-dynamic'

/** Pricing: one cost per included line; Sugati adds them up into the trip price. Staff only. */
export default async function PricingPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  const { id } = await params
  if (!session.can.seePricing) notFound()

  const client = session.sf
  const [trip, lines, costs, info] = await Promise.all([
    loadTripPricing(client, id),
    loadDayLines(client, id),
    loadLineCosts(client, id),
    loadLinePricingInfo(client, id),
  ])
  if (!trip) notFound()
  const days = pricingDays(lines)
  if (days.length === 0) {
    return <main className="mx-auto max-w-5xl p-6 text-sm text-iwb-charcoal/70">{strings().pricing.empty}</main>
  }
  const rates = await loadRates(client, trip.currency)

  return (
    <PricingView
      // Fresh drafts whenever Sugati's figures change (after a save).
      key={costs.map((cost) => `${cost.id}:${cost.sell}`).join('|') + `|${trip.amount}`}
      tripId={id}
      trip={trip}
      days={days}
      costs={costs}
      info={info}
      rates={rates}
      canEdit={session.can.build}
    />
  )
}
