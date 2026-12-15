'use client'

import { useStrings } from '@/lib/i18n/client'

export interface FathomCallSummary {
  recordingId: number
  title: string
  date: string | null
  /** The client(s) on the call. */
  who: string
  recordedBy: string | null
  forThisTrip: boolean
  mine: boolean
}

/**
 * Recent Fathom calls with tick boxes (Peter, Dec 15 2026: a trip can take more than one call).
 * Used on New trip and on an empty trip's Build tab.
 */
export function FathomCallPicker({
  calls,
  selected,
  onToggle,
  onDismiss,
  disabled,
}: {
  calls: FathomCallSummary[]
  selected: number[]
  onToggle: (recordingId: number) => void
  onDismiss?: (recordingId: number) => void
  disabled?: boolean
}) {
  const t = useStrings().build.start.call
  if (calls.length === 0) return <p className="mt-2 text-xs text-iwb-charcoal/70">{t.noCalls}</p>
  return (
    <ul className="mt-2 space-y-2">
      {calls.map((call) => {
        const checked = selected.includes(call.recordingId)
        return (
          <li
            key={call.recordingId}
            className={`flex flex-wrap items-center gap-3 rounded-2xl border bg-white px-4 py-2 text-sm ${checked ? 'border-iwb-green' : 'border-iwb-sand'}`}
          >
            <label className="flex min-w-40 flex-1 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1"
                checked={checked}
                disabled={disabled}
                onChange={() => onToggle(call.recordingId)}
              />
              <span>
                <span className="font-semibold text-iwb-green">
                  {call.title}
                  {call.forThisTrip && <span className="ml-2 text-xs font-normal text-iwb-apricot">{t.thisTrip}</span>}
                </span>
                <span className="block text-xs text-iwb-charcoal/70">
                  {[call.date, call.who, call.mine ? t.byYou : call.recordedBy ? t.recordedBy(call.recordedBy) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
            </label>
            {onDismiss && (
              <button type="button" className="text-xs text-iwb-charcoal/60 underline" onClick={() => onDismiss(call.recordingId)} disabled={disabled}>
                {t.dismiss}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Hand a draft from New trip to the new trip's Build tab without reading the calls twice. */
export const draftHandoffKey = (tripId: string) => `iwb:call-draft:${tripId}`
