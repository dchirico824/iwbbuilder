import { getSession } from '@/lib/auth/session'
import { soqlString } from '@/lib/salesforce/client'
import { getBookingDetails, listAllWork, listLinesByIds, listMyWork, listResearchQueue, loadTeamLoad, type BookingDetail } from '@/lib/salesforce/bookings'
import { teamLoad } from '@/lib/team-load'
import { loadConfig } from '@/lib/salesforce/config'
import { rollUpTravelerFlags, type RaisedTravelerFlag } from '@/lib/traveler-flags'
import { loadTravelerFlagConfig, loadTravelersForFlagsMany } from '@/lib/salesforce/traveler-flags'
import { getStrings } from '@/lib/i18n/server'
import { toDrawerTravellers } from '@/lib/drawer-travellers'
import type { DrawerTraveller } from '@/lib/salesforce/booking-types'
import { WorkList } from './work-list'
import { MoveTripLines } from '@/components/reassign'
import { TaskScope } from './task-scope'
import { listOpenTasks } from '@/lib/salesforce/tasks'
import { missingLineIds } from '@/lib/combined-work'
import { loadTripHeads } from '@/lib/salesforce/trip-heads'

export const dynamic = 'force-dynamic'

/**
 * My tasks (default) and All tasks (`?scope=all`, Dec 11 2026, Peter: "see All Tasks or by owner
 * with a My Tasks default"). All tasks is every assigned open line across the team, with an owner
 * filter, the same way All trips sits beside My trips. `?owner=<User Id>` preselects an owner.
 */
export default async function MyWorkPage({ searchParams }: { searchParams: Promise<{ scope?: string; owner?: string }> }) {
  const t = (await getStrings())
  const session = await getSession()
  const params = await searchParams
  const scope: 'mine' | 'all' = params.scope === 'all' ? 'all' : 'mine'
  const client = session.sf

  const [user] = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM User WHERE Username = ${soqlString(session.salesforceUsername)}`,
  )

  const [bookings, research, config, flagConfig, team, tasks] = await Promise.all([
    scope === 'all' ? listAllWork(client) : user ? listMyWork(client, user.Id) : Promise.resolve([]),
    listResearchQueue(client),
    loadConfig(client),
    loadTravelerFlagConfig(client),
    // Marianne and Sam (roles that can reassign) see the booking team's load.
    session.can.reassign ? loadTeamLoad(client) : Promise.resolve(null),
    // Tasks people added (lib/tasks.ts): one query, plus one for the trips of line tasks.
    scope === 'all' ? listOpenTasks(client, null) : user ? listOpenTasks(client, user.Id) : Promise.resolve([]),
  ])

  // The queue spans trips, so flags are rolled up once per trip and shared by its rows.
  // Two queries for all trips together, to keep Cloudflare's subrequest budget.
  // Lines that one of these tasks is on but that are not in the queue: shown dimmed, for context.
  const contextLines = await listLinesByIds(client, missingLineIds(bookings, tasks))
  const tripIds = [...new Set([...bookings, ...research, ...contextLines].map((b) => b.tripId).filter(Boolean))] as string[]
  // Travellers (flags, drawer) and the trip facts for "By trip", in parallel: three queries.
  const taskTripIds = tasks.map((task) => task.tripId).filter(Boolean) as string[]
  const [people, tripHeads] = await Promise.all([
    loadTravelersForFlagsMany(client, tripIds),
    loadTripHeads(client, [...tripIds, ...taskTripIds]),
  ])
  const flagsByTrip: Record<string, RaisedTravelerFlag[]> = {}
  // The same travellers, as the drawer lists them (names, dates of birth, needs).
  const travellersByTrip: Record<string, DrawerTraveller[]> = {}
  for (const [tripId, p] of Object.entries(people)) {
    flagsByTrip[tripId] = rollUpTravelerFlags(p.travelers, p.trip, flagConfig)
    travellersByTrip[tripId] = toDrawerTravellers(p.travelers)
  }

  // Pre-load the first drawers so opening one is instant; the rest load on click
  // (loadBookingDetail). Capped to stay under Cloudflare's 50 subrequests per request.
  // Three calls for all of them (getBookingDetails), not one per drawer: a long queue used to
  // run past the 50-subrequest limit.
  const visible = [...bookings, ...research].slice(0, 200)
  const details: Record<string, BookingDetail> = {}
  for (const detail of await getBookingDetails(client, visible.map((b) => b.id))) details[detail.id] = detail

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[26px] text-iwb-green">{scope === 'all' ? t.myWork.allTitle : t.myWork.title}</h1>
          <p className="mt-1 text-sm text-iwb-charcoal/70">
            {scope === 'all' ? t.myWork.allHint : (user?.Name ?? session.email)} · {t.work.subtitle(bookings.length, new Set(bookings.map((b) => b.tripId)).size)}
          </p>
        </div>
      </header>
      <TaskScope scope={scope} />

      <WorkList
        key={scope}
        overview
        showOwner={scope === 'all'}
        initialOwner={scope === 'all' ? (params.owner ?? '') : ''}
        userId={user?.Id}
        tasks={tasks}
        contextLines={contextLines}
        tripHeads={tripHeads}
        bookings={bookings} details={details} amberDays={config.statusAmberDays} flagsByTrip={flagsByTrip} travellersByTrip={travellersByTrip} reassignOptions={team?.options} />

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
          <MoveTripLines options={team.options} trips={team.tripsByUser} />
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
          <WorkList bookings={research} details={details} amberDays={config.statusAmberDays} flagsByTrip={flagsByTrip} travellersByTrip={travellersByTrip} reassignOptions={team?.options} />
        )}
      </section>
    </main>
  )
}
