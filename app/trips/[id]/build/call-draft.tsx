'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import type { MatchedDraft } from '@/lib/transcript-draft'
import { useStrings } from '@/lib/i18n/client'
import { applyCallDeparture, dismissFathomCall, draftFromFathomCall, draftFromText } from './actions'

export interface CallSource {
  title: string | null
  url: string | null
  recordingId: number | null
}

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
 * "Draft from a call": paste a transcript or notes, or pick a Fathom call the app could not build
 * on its own. The draft fills the Start-without-a-template form; nothing is written until Build days.
 */
export function CallDraftBox({
  tripId,
  calls,
  onDraft,
}: {
  tripId: string
  calls: FathomCallSummary[]
  onDraft: (draft: MatchedDraft, source: CallSource) => void
}) {
  const t = useStrings().build.start.call
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHidden] = useState<number[]>([])
  const [pending, start] = useTransition()

  function draftPasted() {
    setError(null)
    start(async () => {
      const result = await draftFromText(tripId, text)
      if (result.ok) {
        onDraft(result.draft, { title: null, url: null, recordingId: null })
        setOpen(false)
      } else setError(result.error === 'empty' ? t.tooShort : `${t.failed}${result.detail ? ` (${result.detail})` : ''}`)
    })
  }

  function pickCall(recordingId: number) {
    setError(null)
    start(async () => {
      const result = await draftFromFathomCall(tripId, recordingId)
      if (result.ok) onDraft(result.draft, result.source)
      else setError(result.error === 'gone' ? t.gone : `${t.failed}${result.detail ? ` (${result.detail})` : ''}`)
    })
  }

  function dismiss(recordingId: number) {
    setHidden((current) => [...current, recordingId])
    start(async () => {
      await dismissFathomCall(recordingId)
      router.refresh()
    })
  }

  const shown = calls.filter((call) => !hidden.includes(call.recordingId))

  return (
    <div className="mt-5 rounded-2xl border border-dashed border-iwb-sand bg-iwb-canvas p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base text-iwb-green">{t.title}</h3>
          <p className="text-xs text-iwb-charcoal/70">{t.hint}</p>
        </div>
        {!open && (
          <button type="button" className="iwb-button-secondary" onClick={() => setOpen(true)} disabled={pending}>
            {t.paste}
          </button>
        )}
      </div>

      {open && (
        <div className="mt-3">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={8}
            placeholder={t.placeholder}
            className="w-full rounded-2xl border border-iwb-sand bg-white px-4 py-3 text-sm"
          />
          <div className="mt-2 flex gap-2">
            <button type="button" className="iwb-button" onClick={draftPasted} disabled={pending || text.trim().length === 0}>
              {pending ? t.reading : t.draft}
            </button>
            <button type="button" className="iwb-button-secondary" onClick={() => setOpen(false)} disabled={pending}>
              {t.cancel}
            </button>
          </div>
        </div>
      )}

      {shown.length > 0 && (
        <div className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.reviewTitle}</h4>
          <ul className="mt-2 space-y-2">
            {shown.map((call) => (
              <li key={call.recordingId} className="flex flex-wrap items-center gap-3 rounded-2xl border border-iwb-sand bg-white px-4 py-2 text-sm">
                <div className="min-w-40 flex-1">
                  <div className="font-semibold text-iwb-green">
                    {call.title}
                    {call.forThisTrip && <span className="ml-2 text-xs font-normal text-iwb-apricot">{t.thisTrip}</span>}
                  </div>
                  <div className="text-xs text-iwb-charcoal/70">{[call.date, call.who, call.mine ? t.byYou : call.recordedBy ? t.recordedBy(call.recordedBy) : null].filter(Boolean).join(' · ')}</div>
                </div>
                <button type="button" className="iwb-button-secondary" onClick={() => pickCall(call.recordingId)} disabled={pending}>
                  {t.use}
                </button>
                <button type="button" className="text-xs text-iwb-charcoal/60 underline" onClick={() => dismiss(call.recordingId)} disabled={pending}>
                  {t.dismiss}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  )
}

/** What the call said, above the cities it proposed. */
export function CallFacts({
  tripId,
  draft,
  hasDeparture,
}: {
  tripId: string
  draft: MatchedDraft
  hasDeparture: boolean
}) {
  const t = useStrings().build.start.call
  const router = useRouter()
  const [pending, start] = useTransition()
  const party = [draft.adults !== null ? t.adults(draft.adults) : null, draft.children ? t.children(draft.children) : null]
    .filter(Boolean)
    .join(', ')
  const facts: Array<[string, string | null]> = [
    [t.dates, draft.datesAsSaid ?? draft.departureDate],
    [t.party, party || null],
    [t.interests, draft.interests.join(', ') || null],
    [t.otherPlaces, draft.otherPlaces.join(', ') || null],
    [
      t.named,
      (draft.extras ?? [])
        .map((extra) => {
          const named = [extra.hotel, ...extra.experiences].filter(Boolean)
          const city = draft.plan.find((c) => c.whereToGoId === extra.whereToGoId)?.whereToGoName
          return named.length ? `${city}: ${named.join('; ')}` : null
        })
        .filter(Boolean)
        .join('\n') || null,
    ],
    [t.flights, (draft.flights ?? []).join('\n') || null],
  ]

  return (
    <div className="mt-5 rounded-2xl border border-iwb-apricot bg-white p-4 text-sm">
      <h3 className="font-display text-base text-iwb-green">{t.factsTitle}</h3>
      {draft.summary && <p className="mt-1 whitespace-pre-line text-iwb-charcoal">{draft.summary}</p>}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-iwb-charcoal/70">{label}</dt>
              <dd className="whitespace-pre-line">{value}</dd>
            </div>
          ))}
      </dl>
      {draft.plan.length === 0 && <p className="mt-2 text-red-700">{t.noCities}</p>}
      {!hasDeparture && draft.departureDate && (
        <button
          type="button"
          className="iwb-button-secondary mt-3"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await applyCallDeparture(tripId, draft.departureDate!)
              router.refresh()
            })
          }
        >
          {t.setDeparture(draft.departureDate)}
        </button>
      )}
      <p className="mt-2 text-xs text-iwb-charcoal/60">{t.checkHint}</p>
    </div>
  )
}
