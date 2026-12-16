'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import type { PlanCity } from '@/lib/build-layout'
import type { CallSourceInfo } from '@/lib/fathom-calls'
import type { PlannedTrip } from '@/lib/plan-draft'
import { applyAnswers, defaultAnswers, planWarnings, type PlanAnswers } from '@/lib/trip-plan'
import type { MatchedDraft } from '@/lib/transcript-draft'
import { addDays } from '@/lib/build-layout'
import { useStrings } from '@/lib/i18n/client'
import { useWorking } from '@/components/working'
import { buildPlannedTrip, planFromCall } from './actions'

/**
 * "Review the plan" (Peter, Dec 16 2026): plan every day from the call(s) with the library, show
 * the questions and the completion check, and build only when the builder confirms.
 */
export function PlanReview({
  tripId,
  route,
  departureDate,
  call,
}: {
  tripId: string
  route: PlanCity[]
  departureDate: string | null
  call: { draft: MatchedDraft; source: CallSourceInfo & { text?: string } }
}) {
  const all = useStrings()
  const t = all.build.start.plan
  const router = useRouter()
  const working = useWorking()
  const [planned, setPlanned] = useState<{ result: PlannedTrip; sources: string[]; missing: string[] } | null>(null)
  const [answers, setAnswers] = useState<PlanAnswers>({})
  const [error, setError] = useState<string | null>(null)
  const [buildError, setBuildError] = useState<string | null>(null)
  const [planning, start] = useTransition()

  function plan() {
    setError(null)
    start(async () => {
      const result = await planFromCall(tripId, { source: call.source, route, draft: call.draft })
      if (result.ok) {
        setPlanned({ result: result.planned, sources: result.sources, missing: result.missing })
        // The planner's pick is the first option: start with it chosen (Derek, Dec 16 2026).
        setAnswers(defaultAnswers(result.planned.plan))
      } else setError(result.error === 'gone' ? t.noSource : `${t.failed}${result.detail ? ` (${result.detail})` : ''}`)
    })
  }

  function build() {
    if (!planned) return
    setBuildError(null)
    // Peter (Dec 16 2026): the build must say what happened, next to the button, and open the trip.
    void working.run(all.working.buildingDays, async () => {
      let message: string
      try {
        const result = await buildPlannedTrip(tripId, {
          plan: planned.result.plan,
          answers,
          route,
          warnings,
          call: { draft: call.draft, source: { title: call.source.title, urls: call.source.urls, recordingIds: call.source.recordingIds } },
        })
        if (result.ok) {
          working.toast(t.built(result.created ?? 0))
          router.push(`/trips/${tripId}/build`)
          router.refresh()
          return
        }
        message =
          result.error === 'notEmpty'
            ? all.build.start.notEmpty
            : result.detail === 'NO_DEPARTURE'
              ? all.build.start.blankNeedsDeparture
              : `${t.buildFailed}${result.detail ? ` (${result.detail})` : ''}`
      } catch (thrown) {
        // The request itself died (a Worker limit, the network). Part of the trip may be written:
        // reload so the lines show if they were.
        message = `${t.buildFailed} (${thrown instanceof Error ? thrown.message : String(thrown)})`
        router.refresh()
      }
      setBuildError(message)
      working.toast(message, 'error')
    })
  }

  const p = planned?.result
  // The completion check follows the answers, so a chosen hotel is no longer "no hotel chosen".
  const warnings = useMemo(
    () => (p ? planWarnings(applyAnswers(p.plan, answers), route.map((c) => ({ name: c.whereToGoName, nights: c.nights }))) : []),
    [p, answers, route],
  )
  const open = p ? p.plan.questions.filter((q) => answers[q.id] === undefined).length : 0

  return (
    <div className="mt-6 rounded-2xl border border-iwb-green bg-white p-4">
      <h3 className="font-display text-base text-iwb-green">{t.title}</h3>
      <p className="mt-1 text-xs text-iwb-charcoal/70">{t.hint}</p>
      <button type="button" className="iwb-button mt-3" onClick={plan} disabled={planning || route.length === 0}>
        {planning ? t.planning : p ? t.again : t.plan}
      </button>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      {p && planned && (
        <div className="mt-4 space-y-4 text-sm">
          <p className="text-xs text-iwb-charcoal/70">
            {t.sources(planned.sources.join('; '), p.sourceChars, p.libraryItems)}
            {planned.missing.length > 0 && <span className="text-red-700"> {t.missing(planned.missing.join('; '))}</span>}
          </p>

          {warnings.length > 0 && (
            <div className="rounded-2xl border border-iwb-apricot bg-iwb-canvas p-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.checkTitle}</h4>
              <ul className="mt-1 list-disc pl-5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {p.plan.questions.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.questionsTitle}</h4>
              <p className="mt-1 text-xs text-iwb-charcoal/70">{t.pickedHint}</p>
              <ol className="mt-2 space-y-3">
                {p.plan.questions.map((q) => (
                  <li key={q.id} className="rounded-2xl border border-iwb-sand p-3">
                    <p className="font-semibold text-iwb-green">
                      {q.day ? `${t.day(q.day)}: ` : ''}
                      {q.text}
                    </p>
                    <div className="mt-2 space-y-1">
                      {q.options.map((option, index) => (
                        <label key={index} className="flex items-center gap-2">
                          <input type="radio" name={q.id} checked={answers[q.id] === index} onChange={() => setAnswers((a) => ({ ...a, [q.id]: index }))} />
                          <span>
                            {option.label}
                            {!option.libraryId && <span className="text-xs text-iwb-charcoal/60"> · {t.notLibrary}</span>}
                          </span>
                        </label>
                      ))}
                      <label className="flex items-center gap-2 text-iwb-charcoal/70">
                        <input type="radio" name={q.id} checked={answers[q.id] === 'later'} onChange={() => setAnswers((a) => ({ ...a, [q.id]: 'later' }))} />
                        {t.later}
                      </label>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.daysTitle}</h4>
            <ol className="mt-2 space-y-2">
              {p.plan.days.map((d) => (
                <li key={d.day} className="rounded-2xl bg-iwb-canvas px-4 py-2">
                  <div className="font-semibold text-iwb-green">
                    {t.day(d.day)}
                    {departureDate ? ` · ${addDays(departureDate, d.day - 1)}` : ''}
                    {d.city ? ` · ${d.city}` : ''}
                  </div>
                  <ul className="mt-1 space-y-0.5">
                    {d.items.map((item, index) => (
                      <li key={index}>
                        <span className="text-xs uppercase tracking-wide text-iwb-charcoal/60">{t.kinds[item.kind]}</span> {item.title}
                        {item.kind === 'hotel' && item.nights ? ` (${all.trip.nights(item.nights)})` : ''}
                        {(item.from || item.to) && <span className="text-iwb-charcoal/70"> · {[item.from, item.to].filter(Boolean).join(' → ')}</span>}
                        {item.startTime && <span className="text-iwb-charcoal/70"> · {item.startTime}{item.endTime ? `–${item.endTime}` : ''}</span>}
                        {['hotel', 'tour', 'dinner_reservation'].includes(item.kind) && (
                          <span className={`ml-2 text-xs ${item.libraryId ? 'text-iwb-green' : 'text-red-700'}`}>{item.libraryId ? t.inLibrary : t.notLibrary}</span>
                        )}
                        {!item.arranged && <span className="ml-2 text-xs text-iwb-charcoal/60">{t.independent}</span>}
                        {item.note && <div className="text-xs text-iwb-charcoal/60">{item.note}</div>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>

          {p.plan.deferred.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.deferredTitle}</h4>
              <ul className="mt-1 list-disc pl-5 text-iwb-charcoal/80">
                {p.plan.deferred.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="iwb-button" onClick={build} disabled={working.busy || !departureDate}>
              {t.build}
            </button>
            <span className="text-xs text-iwb-charcoal/70">{open > 0 ? t.openQuestions(open) : t.ready}</span>
          </div>
          {buildError && (
            <p role="alert" className="text-sm text-red-700">
              {buildError}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
