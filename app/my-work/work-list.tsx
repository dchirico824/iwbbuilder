'use client'

import { useState } from 'react'

import type { BookingDetail, BookingSummary } from '@/lib/salesforce/booking-types'
import { groupByBucket } from '@/lib/work-buckets'
import { STATUS_CLASS, statusColour } from '@/lib/status-colour'
import type { RaisedTravelerFlag } from '@/lib/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'
import { strings } from '@/lib/i18n'
import { BookingDrawer } from '@/components/booking-drawer'

/**
 * The queue itself. Bucketing happens here rather than on the server so the boundaries are
 * computed against the viewer's "now" and are unit-testable in isolation.
 */
export function WorkList({
  bookings,
  details,
  amberDays,
  flagsByTrip,
}: {
  bookings: BookingSummary[]
  details: Record<string, BookingDetail>
  /** From IWB_Setting__mdt.Status_Amber_Days — editable by IWB, not hardcoded. */
  amberDays: number
  /** Traveller flags per trip, since the queue spans trips. */
  flagsByTrip: Record<string, RaisedTravelerFlag[]>
}) {
  const t = strings()
  const [openId, setOpenId] = useState<string | null>(null)
  const groups = groupByBucket(bookings)

  if (bookings.length === 0) {
    return <p className="mt-6 text-sm text-iwb-charcoal/70">{t.myWork.empty}</p>
  }

  return (
    <>
      {groups.map(({ bucket, items }) => (
        <section key={bucket} className="mt-6">
          <h2
            className={
              bucket === 'overdue'
                ? 'text-sm font-medium text-red-700'
                : 'text-sm font-medium text-stone-500'
            }
          >
            {t.buckets[bucket]}
            <span className="ml-2 font-normal text-iwb-charcoal/50">{items.length}</span>
          </h2>
          <ul className="mt-2 divide-y divide-iwb-sand rounded-2xl border border-iwb-sand bg-white">
            {items.map((booking) => (
              <li key={booking.id}>
                <button
                  onClick={() => setOpenId(booking.id)}
                  className="flex w-full items-baseline justify-between px-4 py-3 text-left text-sm hover:bg-iwb-canvas"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">
                      {booking.taskTitle ?? booking.name}
                      <span className="ml-2 text-iwb-charcoal/50">{booking.tripName}</span>
                    </span>
                    <TravelerFlagRow flags={booking.tripId ? (flagsByTrip[booking.tripId] ?? []) : []} />
                  </span>
                  <span className="shrink-0 text-iwb-charcoal/70">
                    {booking.stage}
                    {booking.dueDate && (
                      <span className={`ml-3 ${STATUS_CLASS[statusColour(booking.dueDate, amberDays)]}`}>
                        {booking.dueDate}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {openId && details[openId] && (
        <BookingDrawer booking={details[openId]} onClose={() => setOpenId(null)} />
      )}
    </>
  )
}
