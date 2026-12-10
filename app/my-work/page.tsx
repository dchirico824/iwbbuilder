import { getSession } from '@/lib/auth/session'
import { soqlString } from '@/lib/salesforce/client'
import { getBookingDetail, listMyWork, listResearchQueue, loadTeamLoad, type BookingDetail } from '@/lib/salesforce/bookings'
import { teamLoad } from '@/lib/team-load'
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

  const [bookings, research, config, flagConfig, team] = await Promise.all([
    user ? listMyWork(client, user.Id) : Promise.resolve([]),
    listResearchQueue(client),
    loadConfig(client),
    loadTravelerFlagConfig(client),
    // Marianne and Sam (roles that can reassign) see the booking team's load.
    session.can.reassign ? loadTeamLoad(client) : Promise.resolve(null),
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

      {team && (
        <section className="mt-12">
          <h2 className="font-display text-lg text-iwb-green">{t.myWork.teamTitle}</h2>
          <p className="text-sm text-iwb-charcoal/70">{t.myWork.teamHint}</p>
          <table className="mt-3 w-full max-w-2xl text-sm">
            <thead>
              <tr className="border-b border-iwb-sand text-left text-xs uppercase tracking-wide text-iwb-charcoal/70">
                <th className="py-2 pr-3 font-medium">{t.myWork.teamBooker}</th>
                <th className="py-2 pr-3 text-right font-medium">{t.myWork.teamOpen}</th>
                <th className="py-2 pr-3 text-right font-medium">{t.myWork.teamCapacity}</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {teamLoad(team.bookers, team.openByUser).map((row) => (
                <tr key={row.name} className="border-b border-iwb-sand/60">
                  <td className={`py-2 pr-3 ${row.active ? '' : 'text-iwb-charcoal/50'}`}>{row.name}</td>
                  <td className="py-2 pr-3 text-right">{row.open}</td>
                  <td className="py-2 pr-3 text-right">{row.capacity}</td>
                  <td className="py-2 text-xs">
                    {!row.userId ? (
                      <span className="text-red-700">{t.myWork.teamNoUser}</span>
                    ) : !row.active ? (
                      <span className="text-iwb-charcoal/50">{t.myWork.teamInactive}</span>
                    ) : row.over ? (
                      <span className="font-semibold text-red-700">{t.myWork.teamOver(-row.room)}</span>
                    ) : (
                      <span className="text-iwb-charcoal/60">{t.myWork.teamRoom(row.room)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {team.fallback && team.fallback.open > 0 && (
            <p className="mt-2 text-sm text-amber-800">{t.myWork.teamFallback(team.fallback.name, team.fallback.open)}</p>
          )}
        </section>
      )}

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
