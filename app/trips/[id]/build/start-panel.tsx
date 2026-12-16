'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import {
  cityStartDays,
  defaultPlan,
  deriveSegments,
  layoutTrip,
  placeLine,
  totalDays,
  type PlanCity,
} from '@/lib/build-layout'
import type { StartLine } from '@/lib/salesforce/templates'
import { useStrings } from '@/lib/i18n/client'
import { useWorking } from '@/components/working'
import { EXPECTED_MS } from '@/lib/work-timing'
import { buildBlankDays, buildDays, loadStartTemplate } from './actions'
import type { MatchedDraft } from '@/lib/transcript-draft'
import { CallDraftBox, CallFacts, type CallSource, type FathomCallSummary } from './call-draft'
import { draftHandoffKey } from '@/components/fathom-call-picker'
import { PlanReview } from './plan-review'

interface Props {
  tripId: string
  departureDate: string | null
  templates: Array<{ id: string; name: string; nights: number | null }>
  cities: Array<{ id: string; name: string }>
  /** Recent Fathom calls a builder can draft from. */
  calls: FathomCallSummary[]
}

/**
 * Step 1 of the Build tab: template → cities and nights → days. Everything is counted here
 * with the same layout code the server uses to write, so the confirm shows the real number.
 */
export function StartPanel({ tripId, departureDate, templates, cities, calls }: Props) {
  const all = useStrings()
  const t = all.build.start
  const router = useRouter()
  const [templateId, setTemplateId] = useState('')
  // "Start without a template" (Peter, Dec 11 2026): pick cities and nights, get TBD hotel stays.
  const [blank, setBlank] = useState(false)
  const [lines, setLines] = useState<StartLine[] | null>(null)
  const [plan, setPlan] = useState<PlanCity[]>([])
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, startLoading] = useTransition()
  // "Draft from a call" (Peter, Dec 12 2026): what the call said, kept to note on the trip after Build days.
  const [callDraft, setCallDraft] = useState<{ draft: MatchedDraft; source: CallSource } | null>(null)
  // Derek (Dec 16 2026): once the call is read, don't offer the calls and the transcript box again.
  const [otherCalls, setOtherCalls] = useState(false)
  const working = useWorking()
  const building = working.busy

  const segments = useMemo(() => (lines && !blank ? deriveSegments(lines) : []), [lines, blank])
  const planned = useMemo(() => (lines && !blank ? layoutTrip(lines, plan, departureDate) : []), [lines, plan, departureDate, blank])
  const lineCount = blank ? plan.length : planned.length
  const starts = cityStartDays(segments, plan)
  const days = totalDays(segments, plan)
  const tripLevel = lines ? lines.filter((line) => placeLine(line, segments).kind === 'pre').length : 0

  function fromCall(draft: MatchedDraft, source: CallSource) {
    startBlank()
    setPlan(draft.plan)
    setCallDraft({ draft, source })
    setOtherCalls(false)
  }

  // Arrived from New trip with calls already read: use that draft once (components/fathom-call-picker.tsx).
  useEffect(() => {
    try {
      const key = draftHandoffKey(tripId)
      const saved = sessionStorage.getItem(key)
      if (!saved) return
      sessionStorage.removeItem(key)
      const { draft, source } = JSON.parse(saved) as { draft: MatchedDraft; source: CallSource }
      if (draft?.plan) fromCall(draft, source)
    } catch {
      // A broken handoff just leaves the form as it was.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId])

  function startBlank() {
    setCallDraft(null)
    setBlank(true)
    setTemplateId('')
    setLines(null)
    setPlan([])
    setError(null)
    setConfirming(false)
  }

  const addCity = (whereToGoId: string) => {
    const city = cities.find((c) => c.id === whereToGoId)
    if (city) setPlan((current) => [...current, { segment: null, whereToGoId: city.id, whereToGoName: city.name, nights: 2 }])
  }

  function chooseTemplate(id: string) {
    setCallDraft(null)
    setBlank(false)
    setTemplateId(id)
    setLines(null)
    setPlan([])
    setError(null)
    setConfirming(false)
    if (!id) return
    startLoading(async () => {
      const loaded = await loadStartTemplate(id)
      setLines(loaded)
      setPlan(defaultPlan(deriveSegments(loaded)))
    })
  }

  const update = (index: number, change: Partial<PlanCity>) =>
    setPlan((current) => current.map((city, i) => (i === index ? { ...city, ...change } : city)))
  const move = (index: number, by: -1 | 1) =>
    setPlan((current) => {
      const next = [...current]
      const target = index + by
      if (target < 0 || target >= next.length) return current
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  const remove = (index: number) => setPlan((current) => current.filter((_, i) => i !== index))
  const swap = (index: number, whereToGoId: string) => {
    const city = cities.find((c) => c.id === whereToGoId)
    if (city) update(index, { segment: null, whereToGoId: city.id, whereToGoName: city.name })
  }

  function create() {
    setError(null)
    void working.run(all.working.buildingDays, async () => {
      try {
        const result = blank
          ? await buildBlankDays(tripId, plan, callDraft ?? undefined)
          : await buildDays(tripId, templateId, plan)
        setConfirming(false)
        if (result.ok) router.refresh()
        else
          setError(
            result.error === 'notEmpty'
              ? t.notEmpty
              : result.detail === 'NO_DEPARTURE'
                ? t.blankNeedsDeparture
                : `${t.failed}${result.detail ? ` (${result.detail})` : ''}`,
          )
      } catch (thrown) {
        // The request itself died (a Worker limit, the network): say so rather than go quiet,
        // and reload so a partly built trip shows its lines and the clear-and-restart option.
        setConfirming(false)
        setError(`${t.failed} (${thrown instanceof Error ? thrown.message : String(thrown)})`)
        router.refresh()
      }
    }, { expectedMs: EXPECTED_MS.buildDays, steps: all.working.steps.build.slice(0, 3) })
  }

  return (
    <section className="iwb-card">
      <h2 className="font-display text-lg text-iwb-green">{t.title}</h2>
      <p className="mt-1 text-sm text-iwb-charcoal/80">{t.intro}</p>

      <label className="mt-5 block text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">
        {t.templateLabel}
      </label>
      <select
        value={templateId}
        onChange={(event) => chooseTemplate(event.target.value)}
        className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-4 py-2 text-sm"
      >
        <option value="">{t.pickTemplate}</option>
        {templates.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name}
            {template.nights !== null ? ` · ${all.trip.nights(template.nights)}` : ''}
          </option>
        ))}
      </select>

      <div className="mt-3 flex items-center gap-3 text-sm">
        <span className="text-xs uppercase tracking-wide text-iwb-charcoal/60">{t.or}</span>
        <button
          type="button"
          onClick={startBlank}
          className={`rounded-full border px-4 py-1.5 ${blank ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand bg-white text-iwb-green hover:border-iwb-apricot'}`}
        >
          {t.startBlank}
        </button>
      </div>
      {blank && !callDraft && <p className="mt-2 text-xs text-iwb-charcoal/70">{t.blankHint}</p>}

      {callDraft && !otherCalls ? (
        <button type="button" className="mt-4 text-xs text-iwb-green underline" onClick={() => setOtherCalls(true)}>
          {t.call.otherCalls}
        </button>
      ) : (
        <CallDraftBox tripId={tripId} calls={calls} onDraft={fromCall} />
      )}
      {blank && callDraft && <CallFacts tripId={tripId} draft={callDraft.draft} hasDeparture={Boolean(departureDate)} />}

      {loading && <p className="mt-4 text-sm text-iwb-charcoal/70">{t.loading}</p>}

      {lines && segments.length === 0 && <p className="mt-4 text-sm text-red-700">{t.noStays}</p>}

      {(blank || (lines && segments.length > 0)) && (
        <>
          <h3 className="mt-6 font-display text-base text-iwb-green">{t.citiesTitle}</h3>
          {tripLevel > 0 && <p className="mt-1 text-xs text-iwb-charcoal/70">{t.tripLevel(tripLevel)}</p>}
          <ol className="mt-3 space-y-2">
            {plan.map((city, index) => (
              <li
                key={`${index}-${city.whereToGoId}`}
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-iwb-sand bg-iwb-canvas px-4 py-3"
              >
                <span className="w-6 text-center font-display text-iwb-apricot">{index + 1}</span>
                <div className="min-w-40 flex-1">
                  <div className="font-semibold text-iwb-green">{city.whereToGoName}</div>
                  <div className="text-xs text-iwb-charcoal/70">
                    {t.days(starts[index], starts[index] + city.nights)}
                    {city.segment === null && !blank && ` · ${t.swappedHint}`}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  {t.nights}
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={city.nights}
                    onChange={(event) =>
                      update(index, { nights: Math.min(30, Math.max(1, Number(event.target.value) || 1)) })
                    }
                    className="w-16 rounded-full border border-iwb-sand bg-white px-3 py-1 text-sm"
                  />
                </label>
                <select
                  value=""
                  onChange={(event) => swap(index, event.target.value)}
                  className="max-w-40 rounded-full border border-iwb-sand bg-white px-3 py-1 text-xs"
                  aria-label={t.swapFor}
                >
                  <option value="">{t.swapFor}</option>
                  {cities.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1">
                  <IconButton label={t.moveUp} onClick={() => move(index, -1)} disabled={index === 0}>
                    ↑
                  </IconButton>
                  <IconButton label={t.moveDown} onClick={() => move(index, 1)} disabled={index === plan.length - 1}>
                    ↓
                  </IconButton>
                  <IconButton label={t.remove} onClick={() => remove(index)} disabled={!blank && plan.length === 1}>
                    ×
                  </IconButton>
                </div>
              </li>
            ))}
          </ol>
          {blank && (
            <select
              value=""
              onChange={(event) => addCity(event.target.value)}
              aria-label={t.addCity}
              className="mt-2 w-full rounded-full border border-dashed border-iwb-sand bg-white px-4 py-2 text-sm"
            >
              <option value="">{t.addCity}</option>
              {cities.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          )}

          {blank && callDraft && plan.length > 0 && <PlanReview tripId={tripId} route={plan} departureDate={departureDate} call={callDraft} />}

          {!departureDate && <p className="mt-3 text-xs text-iwb-charcoal/70">{blank ? t.blankNeedsDeparture : t.noDeparture}</p>}

          {blank && callDraft && plan.length > 0 ? (
            // Derek (Dec 16 2026): from a call, "Build this plan" is the one build button.
            <button
              type="button"
              className="mt-4 text-xs text-iwb-charcoal/70 underline"
              onClick={() => setConfirming(true)}
              disabled={building || lineCount === 0 || !departureDate}
            >
              {t.plan.skipPlan}
            </button>
          ) : (
            <div className="mt-5 flex items-center justify-between gap-4">
              <span className="text-sm text-iwb-charcoal">{t.summary(lineCount, days)}</span>
              <button
                type="button"
                className="iwb-button"
                onClick={() => setConfirming(true)}
                disabled={building || lineCount === 0 || (blank && !departureDate)}
              >
                {t.buildDays}
              </button>
            </div>
          )}

          {confirming && (
            <div className="mt-4 rounded-2xl border border-iwb-apricot bg-white p-4">
              <p className="font-semibold text-iwb-green">{t.confirmTitle(lineCount)}</p>
              <p className="mt-1 text-sm text-iwb-charcoal/80">{blank ? t.blankConfirmBody : t.confirmBody}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="iwb-button" onClick={create} disabled={building}>
                  {building ? t.building : t.confirm}
                </button>
                <button
                  type="button"
                  className="iwb-button-secondary"
                  onClick={() => setConfirming(false)}
                  disabled={building}
                >
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
    </section>
  )
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="h-8 w-8 rounded-full border border-iwb-sand bg-white text-iwb-green hover:border-iwb-apricot disabled:opacity-30"
    >
      {children}
    </button>
  )
}
