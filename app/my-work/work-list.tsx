'use client'

import { useState } from 'react'

import type { BookingDetail, BookingSummary } from '@/lib/salesforce/booking-types'
import { groupByBucket } from '@/lib/work-buckets'
import { strings } from '@/lib/i18n'
import { BookingDrawer } from '@/components/booking-drawer'

/**
 * The queue itself. Bucketing happens here rather than on the server so the boundaries are
 * computed against the viewer's "now" and are unit-testable in isolation.
 */
export function WorkList({
  bookings,
  details,
}: {
  bookings: BookingSummary[]
  details: Record<string, BookingDetail>
}) {
  const t = strings()
  const [openId, setOpenId] = useState<string | null>(null)
  const groups = groupByBucket(bookings)

  if (bookings.length === 0) {
    return <p className="mt-6 text-sm text-stone-500">{t.myWork.empty}</p>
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
            <span className="ml-2 font-normal text-stone-400">{items.length}</span>
          </h2>
          <ul className="mt-2 divide-y divide-stone-200 rounded border border-stone-200 bg-white">
            {items.map((booking) => (
              <li key={booking.id}>
                <button
                  onClick={() => setOpenId(booking.id)}
                  className="flex w-full items-baseline justify-between px-4 py-3 text-left text-sm hover:bg-stone-50"
                >
                  <span>
                    {booking.taskTitle ?? booking.name}
                    <span className="ml-2 text-stone-400">{booking.tripName}</span>
                  </span>
                  <span className="shrink-0 text-stone-500">
                    {booking.stage}
                    {booking.dueDate && <span className="ml-3">{booking.dueDate}</span>}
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
