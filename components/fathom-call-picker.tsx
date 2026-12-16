'use client'

import { useEffect, useRef, useState } from 'react'

import { useStrings } from '@/lib/i18n/client'
import { findCalls } from '@/app/trips/new/actions'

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
 * Fathom calls with tick boxes (Peter, Dec 15 2026: a trip can take more than one call).
 * Used on New trip and on an empty trip's Build tab.
 *
 * Derek (Dec 16 2026): no list of everyone's meetings. Without a search it shows the builder's own
 * recent calls (and this trip's client's); "Find a call" searches the team's by client name,
 * email or title.
 */
export function FathomCallPicker({
  calls,
  selected,
  onToggle,
  onDismiss,
  disabled,
  tripId = null,
}: {
  calls: FathomCallSummary[]
  selected: number[]
  onToggle: (recordingId: number) => void
  onDismiss?: (recordingId: number) => void
  disabled?: boolean
  tripId?: string | null
}) {
  const t = useStrings().build.start.call
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<FathomCallSummary[] | null>(null)
  const [searching, setSearching] = useState(false)
  // Every call the builder has seen, so a ticked call stays on screen when the search changes.
  const known = useRef(new Map<number, FathomCallSummary>())
  for (const call of [...calls, ...(found ?? [])]) known.current.set(call.recordingId, call)

  useEffect(() => {
    const text = query.trim()
    if (text.length < 2) {
      setFound(null)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      setSearching(true)
      findCalls(text, tripId)
        .then((result) => live && setFound(result))
        .catch(() => live && setFound([]))
        .finally(() => live && setSearching(false))
    }, 350)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, tripId])

  const listed = found ?? calls
  const tickedElsewhere = selected
    .filter((id) => !listed.some((call) => call.recordingId === id))
    .map((id) => known.current.get(id))
    .filter((call): call is FathomCallSummary => Boolean(call))
  const shown = [...tickedElsewhere, ...listed]

  return (
    <div className="mt-2">
      <label className="block text-sm">
        <span className="text-xs text-iwb-charcoal/70">{t.searchLabel}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t.searchPlaceholder}
          className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-4 py-1.5 text-sm"
        />
      </label>
      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{found ? t.searchResults : t.reviewTitle}</h4>
      {searching && <p className="mt-2 text-xs text-iwb-charcoal/70">{t.searching}</p>}
      {!searching && shown.length === 0 && <p className="mt-2 text-xs text-iwb-charcoal/70">{found ? t.noMatches : t.noCalls}</p>}
      <CallList calls={shown} selected={selected} onToggle={onToggle} onDismiss={onDismiss} disabled={disabled} />
    </div>
  )
}

function CallList({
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
  if (calls.length === 0) return null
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
