'use client'

import { useState, useTransition } from 'react'

import { strings } from '@/lib/i18n'
import { toggleResearch } from './actions'

/** Builder-only research flag. Bookers get a static marker instead (see the page). */
export function ResearchToggle({
  tripId,
  lineId,
  initial,
}: {
  tripId: string
  lineId: string
  initial: boolean
}) {
  const t = strings()
  const [on, setOn] = useState(initial)
  const [pending, startTransition] = useTransition()

  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={on}
      title={on ? t.bookings.researchOn : t.bookings.researchOff}
      onClick={() =>
        startTransition(async () => {
          const next = !on
          setOn(next)
          try {
            await toggleResearch(tripId, lineId, next)
          } catch {
            setOn(!next) // put it back; the server refused
          }
        })
      }
      className={`rounded border px-2 py-0.5 text-xs disabled:opacity-50 ${
        on
          ? 'border-amber-300 bg-amber-50 text-amber-800'
          : 'border-stone-200 text-stone-400 hover:border-stone-300'
      }`}
    >
      {t.bookings.research}
    </button>
  )
}
