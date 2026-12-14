'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { reassignLine, reassignTrip, type ReassignResult } from '@/app/reassign-actions'
import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import type { BookingDetail } from '@/lib/salesforce/booking-types'
import type { BookerOption, OpenTripLoad } from '@/lib/team-load'

const select = 'rounded-full border border-iwb-sand bg-white px-3 py-1 text-sm disabled:opacity-50'
const button = 'rounded-full bg-iwb-green px-3 py-1 font-button font-bold text-xs text-iwb-cream hover:opacity-90 disabled:opacity-50'

function useReassign() {
  const t = useStrings()
  const working = useWorking()
  const router = useRouter()
  return {
    t,
    busy: working.busy,
    run(action: () => Promise<ReassignResult>, after?: (result: Extract<ReassignResult, { ok: true }>) => void) {
      void working.run(t.working.saving, async () => {
        const result = await action().catch(() => ({ ok: false, error: t.errors.saveFailed }) as ReassignResult)
        if (!result.ok) {
          working.toast(result.error, 'error')
          return
        }
        working.toast(t.reassign.moved(result.moved))
        after?.(result)
        router.refresh()
      })
    },
  }
}

/** The assignee of one line, as a picker (drawer and Bookings tab). */
export function ReassignLine({
  bookingId,
  assigneeId,
  assigneeName,
  options,
  onDone,
}: {
  bookingId: string
  assigneeId: string | null
  assigneeName?: string | null
  options: readonly BookerOption[]
  onDone?: (detail: BookingDetail | null | undefined) => void
}) {
  const { t, busy, run } = useReassign()
  const known = options.some((o) => o.userId === assigneeId)
  return (
    <select
      aria-label={t.reassign.assignTo}
      value={assigneeId ?? ''}
      disabled={busy}
      onChange={(event) => {
        const to = event.target.value
        if (to && to !== assigneeId) run(() => reassignLine(bookingId, to), (result) => onDone?.(result.detail))
      }}
      className={select}
    >
      {!assigneeId && <option value="">{t.bookings.unassigned}</option>}
      {assigneeId && !known && <option value={assigneeId}>{assigneeName ?? assigneeId}</option>}
      {options.map((o) => (
        <option key={o.userId} value={o.userId}>
          {o.name}
        </option>
      ))}
    </select>
  )
}

/** Bookings tab: every open line on this trip to one booker. */
export function ReassignWholeTrip({ tripId, options }: { tripId: string; options: readonly BookerOption[] }) {
  const { t, busy, run } = useReassign()
  const [to, setTo] = useState('')
  const name = options.find((o) => o.userId === to)?.name ?? ''
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold text-iwb-green">{t.reassign.wholeTrip}</span>
      <select aria-label={t.reassign.assignTo} value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} className={select}>
        <option value="">{t.reassign.pick}</option>
        {options.map((o) => (
          <option key={o.userId} value={o.userId}>
            {o.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy || !to}
        className={button}
        onClick={() => {
          if (window.confirm(t.reassign.confirmTrip(name))) run(() => reassignTrip(tripId, to), () => setTo(''))
        }}
      >
        {t.reassign.move}
      </button>
    </div>
  )
}

/** Team load table: move one booker's open lines on a chosen trip to another booker. */
export function MoveTripLines({ options, trips }: { options: readonly BookerOption[]; trips: readonly OpenTripLoad[] }) {
  const { t, busy, run } = useReassign()
  const [from, setFrom] = useState('')
  const [trip, setTrip] = useState('')
  const [to, setTo] = useState('')
  const theirTrips = trips.filter((x) => x.userId === from)
  const holders = [...new Map(trips.map((x) => [x.userId, options.find((o) => o.userId === x.userId)?.name ?? x.userId])).entries()]
    .map(([userId, name]) => ({ userId, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const chosen = theirTrips.find((x) => x.tripId === trip)
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold text-iwb-green">{t.reassign.moveLines}</span>
      <select aria-label={t.reassign.from} value={from} disabled={busy} onChange={(e) => { setFrom(e.target.value); setTrip('') }} className={select}>
        <option value="">{t.reassign.from}</option>
        {holders.map((h) => (
          <option key={h.userId} value={h.userId}>
            {h.name}
          </option>
        ))}
      </select>
      <select aria-label={t.reassign.trip} value={trip} disabled={busy || !from} onChange={(e) => setTrip(e.target.value)} className={select}>
        <option value="">{t.reassign.trip}</option>
        {theirTrips.map((x) => (
          <option key={x.tripId} value={x.tripId}>
            {x.tripName} ({x.open})
          </option>
        ))}
      </select>
      <select aria-label={t.reassign.assignTo} value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} className={select}>
        <option value="">{t.reassign.to}</option>
        {options.filter((o) => o.userId !== from).map((o) => (
          <option key={o.userId} value={o.userId}>
            {o.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy || !from || !trip || !to}
        className={button}
        onClick={() => {
          const name = options.find((o) => o.userId === to)?.name ?? ''
          if (chosen && window.confirm(t.reassign.confirmMove(chosen.open, chosen.tripName, name)))
            run(() => reassignTrip(trip, to, from), () => { setTrip(''); setTo('') })
        }}
      >
        {t.reassign.move}
      </button>
    </div>
  )
}
