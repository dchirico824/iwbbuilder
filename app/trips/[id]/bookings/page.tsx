import { getSession } from '@/lib/auth/session'
import { soqlString } from '@/lib/salesforce/client'
import { loadConfig } from '@/lib/salesforce/config'
import { getFlaggableBookings, getTripHeader } from '@/lib/salesforce/trip'
import { evaluateDeadlineAlerts } from '@/lib/deadline-alerts'
import { STATUS_CLASS, statusColour } from '@/lib/status-colour'
import { getStrings } from '@/lib/i18n/server'
import { flagsForLine, rollUpTravelerFlags } from '@/lib/traveler-flags'
import { loadTravelerFlagConfig, loadTravelersForFlags } from '@/lib/salesforce/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'
import { ResearchToggle } from './research-toggle'
import { cantBookYet } from '@/lib/salesforce/booking-types'
import { loadBookerOptions } from '@/lib/salesforce/bookings'
import { ReassignLine, ReassignWholeTrip } from '@/components/reassign'
import { RelatedTasks } from '@/components/tasks'
import { CancelTrip } from '@/components/cancel-trip'
import { CATEGORY_ORDER, categoryOf } from '@/lib/by-trip'
import { PauseLabel } from '@/components/pause-label'
import { pauseTone } from '@/lib/my-work'

export const dynamic = 'force-dynamic'

interface Row {
  Id: string
  Task_Title__c: string | null
  Name: string
  Booking_Stage__c: string | null
  Booking_Action_By__c: string | null
  sugati__SB_Component_Name__c: string | null
  sugati__SB_Day__c: number | null
  Needs_Research__c: boolean
  Booking_Assignee__c: string | null
  sugati__SB_Supplier__c: string | null
  sugati__SB_Supplier__r: { Name?: string } | null
  sugati__SB_Booking_Status__c: string | null
}

/**
 * The Bookings tab: every bookable line on the trip, the shared record the Build tab creates
 * and the task app works. Red-flag icons mark the lines a trip-level flag is actually about,
 * so a flag in the header can be traced to a row.
 */
export default async function TripBookingsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = (await getStrings())
  const session = await getSession()
  const { id } = await params
  const client = session.sf

  const [rows, trip, flaggable, config, assignees, flagConfig, people, reassignOptions] = await Promise.all([
    client.soql<Row>(
      `SELECT Id, Name, Task_Title__c, Booking_Stage__c, Booking_Action_By__c,
              sugati__SB_Component_Name__c, sugati__SB_Day__c, Needs_Research__c,
              Booking_Assignee__c, sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name, sugati__SB_Booking_Status__c
       FROM sugati__Supplier_Booking__c
       WHERE sugati__SB_Opportunity__c = ${soqlString(id)}
         AND Booking_Stage__c != null
       ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST`,
    ),
    getTripHeader(client, id),
    getFlaggableBookings(client, id),
    loadConfig(client),
    client.soql<{ Id: string; Name: string }>(
      `SELECT Id, Name FROM User WHERE Id IN (
         SELECT Booking_Assignee__c FROM sugati__Supplier_Booking__c
         WHERE sugati__SB_Opportunity__c = ${soqlString(id)} AND Booking_Assignee__c != null)`,
    ),
    loadTravelerFlagConfig(client),
    loadTravelersForFlags(client, id),
    // Liaison and owners reassign lines here (docs/roles.md).
    session.can.reassign ? loadBookerOptions(client) : Promise.resolve(null),
  ])

  // Traveller flags are rolled up for the party; each row shows only those that apply to its\n  // type (Applies_To__c on IWB_Traveler_Flag__mdt): dietary on restaurants, mobility on hotels.\n  // Trip-wide ones (Nervous, VIP...) are in the trip header.
  const travelerFlags = rollUpTravelerFlags(people.travelers, people.trip, flagConfig)

  const flags = trip ? evaluateDeadlineAlerts(trip, flaggable, config.deadlineAlerts) : []
  // Which flags touch which row, so the header count and the row icons agree.
  const flagsByBooking = new Map<string, string[]>()
  for (const flag of flags) {
    for (const bookingId of flag.bookingIds) {
      flagsByBooking.set(bookingId, [...(flagsByBooking.get(bookingId) ?? []), flag.message])
    }
  }

  const userName = new Map(assignees.map((u) => [u.Id, u.Name]))
  // Same capability the server action enforces, so the control and the rule cannot drift.
  const canFlagResearch = session.can.build

  if (rows.length === 0) {
    return <main className="p-8 text-sm text-iwb-charcoal/70">{t.bookings.empty}</main>
  }

  return (
    <main className="p-6">
      <div className="iwb-card overflow-x-auto">
        <h2 className="mb-4 font-display text-xl text-iwb-green">{t.bookings.title}</h2>
        {reassignOptions && <ReassignWholeTrip tripId={id} options={reassignOptions} />}
        {session.can.reassign && (
          <div className="mb-4">
            <CancelTrip
              tripId={id}
              openLines={rows.filter((row) => row.Booking_Stage__c !== 'Booking Complete' && row.sugati__SB_Booking_Status__c !== 'Cancelled').length}
            />
          </div>
        )}
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-iwb-sand text-left text-xs uppercase tracking-wide text-iwb-charcoal/70">
            <th className="py-2 pr-3 font-medium">{t.bookings.component}</th>
            <th className="py-2 pr-3 font-medium">{t.booking.stage}</th>
            <th className="py-2 pr-3 font-medium">{t.booking.dueDate}</th>
            <th className="py-2 pr-3 font-medium">{t.bookings.assignee}</th>
            <th className="py-2 font-medium">{t.bookings.research}</th>
          </tr>
        </thead>
        {/* Grouped by category, as the team groups bookings (Lodging, Car services, Trains…). */}
        {CATEGORY_ORDER.map((category) => {
          const inCategory = rows.filter((row) => categoryOf(row.sugati__SB_Component_Name__c) === category)
          if (inCategory.length === 0) return null
          return (
        <tbody key={category}>
          <tr>
            <th colSpan={5} className="pb-1 pt-4 text-left text-xs font-semibold uppercase tracking-wider text-iwb-green">
              {t.work.categories[category]} · {inCategory.length}
            </th>
          </tr>
          {inCategory.map((row) => {
            const rowFlags = flagsByBooking.get(row.Id) ?? []
            return (
              <tr key={row.Id} className="border-b border-iwb-sand/60 align-top">
                <td className="py-2 pr-3">
                  {rowFlags.length > 0 && (
                    <span className="mr-1 text-red-600" title={rowFlags.join('\n')} aria-label={t.trip.deadlineAlerts}>
                      ⚑
                    </span>
                  )}
                  {row.Task_Title__c ?? row.Name}
                  <span className="ml-2 text-iwb-charcoal/50">{row.sugati__SB_Component_Name__c}</span>
                  {cantBookYet(
                    { stage: row.Booking_Stage__c, supplierId: row.sugati__SB_Supplier__c, supplierName: row.sugati__SB_Supplier__r?.Name ?? null },
                    trip?.stage ?? null,
                  ) && (
                    <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">{t.bookings.cantBookTbd}</span>
                  )}
                  <TravelerFlagRow flags={flagsForLine(travelerFlags, row.sugati__SB_Component_Name__c)} className="ml-2 align-middle" />
                </td>
                <td className="py-2 pr-3 text-iwb-charcoal/80">
                  {pauseTone(row.Booking_Stage__c) ? <PauseLabel stage={row.Booking_Stage__c} /> : row.Booking_Stage__c}
                  {row.sugati__SB_Booking_Status__c === 'Cancelled' && (
                    <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">{t.booking.cancel.cancelled}</span>
                  )}
                </td>
                <td className={`py-2 pr-3 ${STATUS_CLASS[statusColour(row.Booking_Action_By__c, config.statusAmberDays)]}`}>
                  {row.Booking_Action_By__c ?? t.booking.noDueDate}
                </td>
                <td className="py-2 pr-3 text-iwb-charcoal/80">
                  {reassignOptions ? (
                    <ReassignLine
                      bookingId={row.Id}
                      assigneeId={row.Booking_Assignee__c}
                      assigneeName={row.Booking_Assignee__c ? userName.get(row.Booking_Assignee__c) : null}
                      options={reassignOptions}
                    />
                  ) : row.Booking_Assignee__c ? (
                    (userName.get(row.Booking_Assignee__c) ?? row.Booking_Assignee__c)
                  ) : (
                    <span className="text-iwb-charcoal/50">{t.bookings.unassigned}</span>
                  )}
                </td>
                <td className="py-2">
                  {canFlagResearch ? (
                    <ResearchToggle tripId={id} lineId={row.Id} initial={row.Needs_Research__c} />
                  ) : (
                    // Bookers see the trip read-only (docs/roles.md).
                    row.Needs_Research__c && <span className="text-xs text-amber-700">{t.bookings.research}</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
          )
        })}
      </table>
      </div>
      <div className="iwb-card mt-6">
        {/* Open tasks on the trip and on its lines; a new one can be for the trip, a line, or neither. */}
        <RelatedTasks
          relatedIds={[id, ...rows.map((row) => row.Id)]}
          choices={[
            { id, label: t.tasks.relatedTrip(trip?.name ?? '') },
            ...rows.map((row) => ({ id: row.Id, label: t.tasks.relatedLine(row.Task_Title__c ?? row.Name) })),
            { id: null, label: t.tasks.relatedNone },
          ]}
        />
      </div>
    </main>
  )
}
