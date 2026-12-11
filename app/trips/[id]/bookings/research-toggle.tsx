'use client'

import { useState } from 'react'

import { useStrings } from '@/lib/i18n/client'
import { useWorking } from '@/components/working'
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
  const t = useStrings()
  const [on, setOn] = useState(initial)
  const working = useWorking()
  const pending = working.busy

  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={on}
      title={on ? t.bookings.researchOn : t.bookings.researchOff}
      onClick={() =>
        void working.run(t.working.saving, async () => {
          const next = !on
          setOn(next)
          try {
            await toggleResearch(tripId, lineId, next)
          } catch {
            setOn(!next) // put it back; the server refused
            working.toast(t.errors.saveFailed, 'error')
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
