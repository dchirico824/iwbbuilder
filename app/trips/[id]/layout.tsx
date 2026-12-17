import Link from 'next/link'
import { notFound } from 'next/navigation'
import { after } from 'next/server'

import { getSession } from '@/lib/auth/session'
import { loadConfig } from '@/lib/salesforce/config'
import { getFlaggableBookings, getTripHeader } from '@/lib/salesforce/trip'
import { evaluateDeadlineAlerts } from '@/lib/deadline-alerts'
import { rollUpTravelerFlags } from '@/lib/traveler-flags'
import { loadTravelerFlagConfig, loadTravelersForFlags } from '@/lib/salesforce/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'
import { getStrings } from '@/lib/i18n/server'
import { loadWorkflow } from '@/lib/salesforce/workflow'
import { fillBlankSummary, refreshDayCovers } from '@/lib/salesforce/trip-summary'
import { digitalItineraryUrl } from '@/lib/workflow'
import { TripTabs } from './trip-tabs'
import { WorkflowBar } from './workflow-bar'

export const dynamic = 'force-dynamic'

/**
 * The merged trip page. Phase 3's "done when" is that the builder and the booker see the
 * same trip, so the header, the tabs and the alerts are identical for both roles — what
 * differs is what each can edit, decided inside the tabs.
 *
 * Deadline alerts are computed here rather than per tab so the count is consistent wherever you
 * are, and so one query serves every tab.
 */
export default async function TripLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ id: string }>
}) {
  const t = (await getStrings())
  const session = await getSession()
  const { id } = await params
  const client = session.sf

  const trip = await getTripHeader(client, id)
  if (!trip) notFound()
  // "Your Journey" empty (Peter, Dec 17 2026): fill it once the itinerary settings exist.
  after(() => fillBlankSummary(client, id).catch((error) => console.error('blank trip summary not filled', error)))
  // Day photos (Peter, Dec 17 2026): tours and activities before transport.
  after(() => refreshDayCovers(client, id).catch((error) => console.error('day cover photos not refreshed', error)))

  const [bookings, config, flagConfig, people, workflow] = await Promise.all([
    getFlaggableBookings(client, id),
    loadConfig(client),
    loadTravelerFlagConfig(client),
    loadTravelersForFlags(client, id),
    loadWorkflow(client, id),
  ])
  const flags = evaluateDeadlineAlerts(trip, bookings, config.deadlineAlerts)
  const travelerFlags = rollUpTravelerFlags(people.travelers, people.trip, flagConfig)

  const tabs = [
    { href: `/trips/${id}/build`, label: t.trip.tabs.build },
    { href: `/trips/${id}/bookings`, label: t.trip.tabs.bookings },
    { href: `/trips/${id}/checklist`, label: t.trip.tabs.checklist },
    { href: `/trips/${id}/travelers`, label: t.trip.tabs.travelers },
    ...(session.can.seePricing ? [{ href: `/trips/${id}/pricing`, label: t.trip.tabs.pricing }] : []),
    { href: `/trips/${id}/preview`, label: t.trip.tabs.preview },
  ]

  return (
    <div className="min-h-screen">
      <header className="border-b border-iwb-sand bg-white px-8 pt-6">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-2xl text-iwb-green">{trip.name}</h1>
          <TravelerFlagRow flags={travelerFlags} labels />
          <Link href={`/trips/${id}/travelers`} className="text-xs text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{t.travelerFlags.edit}</Link>
          {/* The client's digital itinerary, on every trip tab (Peter, Dec 11 2026). The URL comes with the
              workflow row already loaded here, so it costs no extra Salesforce call. */}
          <a
            href={workflow?.itineraryUrl ?? digitalItineraryUrl(id, null)}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto shrink-0 rounded-full border border-iwb-green px-4 py-1.5 font-bold text-xs text-iwb-green hover:bg-iwb-green hover:text-iwb-canvas"
          >
            {t.trip.digitalItinerary} ↗
          </a>
        </div>
        <p className="mt-1 text-sm text-iwb-charcoal/80">
          {trip.stage}
          {trip.departureDate && ` · ${t.trip.departs} ${trip.departureDate}`}
          {trip.nights !== null && ` · ${t.trip.nights(trip.nights)}`}
          {trip.pax !== null && ` · ${t.trip.pax(trip.pax)}`}
          {trip.reference && ` · ${t.trip.reference} ${trip.reference}`}
        </p>

        {workflow && <WorkflowBar workflow={workflow} senderName={session.name} canEdit={session.can.build} />}

        {flags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {flags.map((flag) => (
              <li
                key={flag.key}
                className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-800"
                title={`${flag.message} — ${t.trip.affected(flag.bookingIds.length)}`}
              >
                <span aria-hidden>⚑</span> {flag.message}
                <span className="ml-1 text-red-500">{flag.bookingIds.length}</span>
              </li>
            ))}
          </ul>
        )}

        <TripTabs tabs={tabs} />
      </header>

      {children}
    </div>
  )
}
