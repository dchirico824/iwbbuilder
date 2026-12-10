'use client'

import { useState } from 'react'

import type { BookingDetail, BookingSummary } from '@/lib/salesforce/booking-types'
import { groupByBucket } from '@/lib/work-buckets'
import { STATUS_CLASS, statusColour } from '@/lib/status-colour'
import { WORK_FILTERS, componentIcon, isTbdSupplier, matchesFilter, stageNumber, workStats, type WorkFilter } from '@/lib/my-work'
import { flagsForLine, type RaisedTravelerFlag } from '@/lib/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'
import { ComponentIconTile } from '@/components/component-icon'
import { strings } from '@/lib/i18n'
import { BookingDrawer } from '@/components/booking-drawer'

/**
 * The queue, after the task app prototype: filter chips, stat cards, rows grouped by when
 * they are due, and the booking drawer beside the list. Bucketing and counting happen here
 * rather than on the server so they use the viewer's "now" (lib/my-work.ts, tested).
 */
export function WorkList({
  bookings,
  details,
  amberDays,
  flagsByTrip,
  overview = false,
}: {
  bookings: BookingSummary[]
  details: Record<string, BookingDetail>
  /** From IWB_Setting__mdt.Status_Amber_Days — editable by IWB, not hardcoded. */
  amberDays: number
  /** Traveller flags per trip, since the queue spans trips. */
  flagsByTrip: Record<string, RaisedTravelerFlag[]>
  /** Show the filters and stat cards (the main queue, not the research list under it). */
  overview?: boolean
}) {
  const t = strings()
  const w = t.work
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<WorkFilter>('all')
  const now = new Date()
  const visible = bookings.filter((booking) => matchesFilter(booking, filter, now))
  const groups = groupByBucket(visible)
  const stats = workStats(bookings, now)

  if (bookings.length === 0) {
    return (
      <p className="mt-6 rounded-2xl border border-dashed border-iwb-sand bg-white p-8 text-center text-sm text-iwb-charcoal/70">
        {t.myWork.empty}
      </p>
    )
  }

  return (
    <div className="mt-4 flex flex-wrap items-start gap-5">
      <div className="min-w-0 flex-[999_1_560px] space-y-5">
        {overview && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {WORK_FILTERS.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={`min-h-9 rounded-full border px-3 text-sm ${
                    filter === value ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand bg-white hover:border-iwb-apricot'
                  }`}
                >
                  {w.filters[value]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Stat value={stats.overdue} label={w.stats.overdue} tone="text-red-700" onClick={() => setFilter('overdue')} />
              <Stat value={stats.today} label={w.stats.today} tone="text-amber-700" onClick={() => setFilter('today')} />
              <Stat value={stats.week} label={w.stats.week} tone="text-iwb-green" onClick={() => setFilter('week')} />
              <Stat value={stats.waiting} label={w.stats.waiting} tone="text-iwb-green" onClick={() => setFilter('waiting')} />
            </div>
          </>
        )}

        {groups.map(({ bucket, items }) => (
          <section key={bucket}>
            <h2
              className={`mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${
                bucket === 'overdue' ? 'text-red-700' : 'text-iwb-charcoal/70'
              }`}
            >
              {t.buckets[bucket]}
              <span className="rounded-full bg-iwb-sand px-2 text-xs font-semibold normal-case tracking-normal text-iwb-green">
                {items.length}
              </span>
            </h2>
            <ul className="overflow-hidden rounded-2xl border border-iwb-sand bg-white">
              {items.map((booking) => {
                const step = stageNumber(booking.stage)
                const selected = booking.id === openId
                return (
                  <li key={booking.id} className="border-t border-iwb-sand first:border-t-0">
                    <button
                      type="button"
                      onClick={() => setOpenId(booking.id)}
                      className={`flex min-h-[60px] w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-iwb-canvas ${
                        selected ? 'bg-iwb-canvas shadow-[inset_3px_0_0_#103432]' : ''
                      }`}
                    >
                      <span
                        title={booking.stage ?? ''}
                        className={`w-9 shrink-0 rounded-md py-1 text-center text-[11px] font-bold ${
                          step ? 'bg-iwb-sand text-iwb-green' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {step ?? '‖'}
                      </span>
                      <ComponentIconTile kind={componentIcon(booking.componentType)} label={booking.componentType} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-iwb-green">{booking.taskTitle ?? booking.name}</span>
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-iwb-charcoal/70">
                          <span>{booking.stage}</span>
                          {booking.tripName && <span>· {booking.tripName}</span>}
                          {booking.serviceDate && <span>· {w.serviceOn(booking.serviceDate)}</span>}
                          {booking.needsResearch && (
                            <span className="rounded-full bg-amber-100 px-2 font-semibold text-amber-800">{w.research}</span>
                          )}
                          {isTbdSupplier(booking.supplierName) && (
                            <span className="rounded-full bg-red-50 px-2 font-semibold text-red-700">TBD</span>
                          )}
                          <TravelerFlagRow flags={booking.tripId ? flagsForLine(flagsByTrip[booking.tripId] ?? [], booking.componentType) : []} />
                        </span>
                      </span>
                      {booking.dueDate && (
                        <span
                          className={`shrink-0 whitespace-nowrap text-xs font-semibold ${STATUS_CLASS[statusColour(booking.dueDate, amberDays)]}`}
                        >
                          {booking.dueDate}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {visible.length === 0 && (
          <p className="rounded-2xl border border-dashed border-iwb-sand bg-white p-8 text-center text-sm text-iwb-charcoal/70">
            {w.nothingHere}
          </p>
        )}
      </div>

      {openId && details[openId] && <BookingDrawer key={openId} booking={details[openId]} onClose={() => setOpenId(null)} flags={details[openId].tripId ? flagsForLine(flagsByTrip[details[openId].tripId!] ?? [], details[openId].componentType) : []} />}
    </div>
  )
}

function Stat({ value, label, tone, onClick }: { value: number; label: string; tone: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-2xl border border-iwb-sand bg-white px-3.5 py-3 text-left hover:border-iwb-apricot"
    >
      <b className={`block text-2xl leading-tight ${tone}`}>{value}</b>
      <span className="text-xs text-iwb-charcoal/70">{label}</span>
    </button>
  )
}
