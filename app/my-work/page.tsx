import { getSession } from '@/lib/auth/session'
import { soqlString } from '@/lib/salesforce/client'
import { getBookingDetail, listMyWork, listResearchQueue, type BookingDetail } from '@/lib/salesforce/bookings'
import { loadConfig } from '@/lib/salesforce/config'
import { rollUpTravelerFlags, type RaisedTravelerFlag } from '@/lib/traveler-flags'
import { loadTravelerFlagConfig, loadTravelersForFlags } from '@/lib/salesforce/traveler-flags'
import { strings } from '@/lib/i18n'
import { WorkList } from './work-list'

export const dynamic = 'force-dynamic'

export default async function MyWorkPage() {
  const t = strings()
  const session = await getSession()
  const client = session.sf

  const [user] = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM User WHERE Username = ${soqlString(session.salesforceUsername)}`,
  )

  const [bookings, research, config, flagConfig] = await Promise.all([
    user ? listMyWork(client, user.Id) : Promise.resolve([]),
    listResearchQueue(client),
    loadConfig(client),
    loadTravelerFlagConfig(client),
  ])

  // The queue spans trips, so flags are rolled up once per trip and shared by its cards.
  // One query per distinct trip rather than per booking - a queue of 40 bookings is usually
  // a handful of trips.
  const tripIds = [...new Set([...bookings, ...research].map((b) => b.tripId).filter(Boolean))] as string[]
  const flagsByTrip: Record<string, RaisedTravelerFlag[]> = {}
  await Promise.all(
    tripIds.map(async (tripId) => {
      const people = await loadTravelersForFlags(client, tripId)
      flagsByTrip[tripId] = rollUpTravelerFlags(people.travelers, people.trip, flagConfig)
    }),
  )

  // Pre-load the drawer records so opening one is instant. Safe because a queue is a
  // working list, not a report — if it ever grows past a few dozen the drawer should
  // fetch on demand instead.
  const visible = [...bookings, ...research].slice(0, 50)
  const details: Record<string, BookingDetail> = {}
  for (const detail of await Promise.all(visible.map((b) => getBookingDetail(client, b.id)))) {
    if (detail) details[detail.id] = detail
  }

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[26px] text-iwb-green">{t.myWork.title}</h1>
          <p className="mt-1 text-sm text-iwb-charcoal/70">
            {user?.Name ?? session.email} · {t.work.subtitle(bookings.length, new Set(bookings.map((b) => b.tripId)).size)}
          </p>
        </div>
      </header>

      <WorkList overview bookings={bookings} details={details} amberDays={config.statusAmberDays} flagsByTrip={flagsByTrip} />

      <section className="mt-12">
        <h2 className="font-display text-lg text-iwb-green">{t.myWork.researchTitle}</h2>
        <p className="text-sm text-iwb-charcoal/70">{t.myWork.researchHint}</p>
        {research.length === 0 ? (
          <p className="mt-3 text-sm text-iwb-charcoal/70">{t.myWork.researchEmpty}</p>
        ) : (
          <WorkList bookings={research} details={details} amberDays={config.statusAmberDays} flagsByTrip={flagsByTrip} />
        )}
      </section>
    </main>
  )
}
