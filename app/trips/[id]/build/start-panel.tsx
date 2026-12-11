'use client'

import { useMemo, useState, useTransition } from 'react'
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
import { buildDays, loadStartTemplate } from './actions'

interface Props {
  tripId: string
  departureDate: string | null
  templates: Array<{ id: string; name: string; nights: number | null }>
  cities: Array<{ id: string; name: string }>
}

/**
 * Step 1 of the Build tab: template → cities and nights → days. Everything is counted here
 * with the same layout code the server uses to write, so the confirm shows the real number.
 */
export function StartPanel({ tripId, departureDate, templates, cities }: Props) {
  const all = useStrings()
  const t = all.build.start
  const router = useRouter()
  const [templateId, setTemplateId] = useState('')
  const [lines, setLines] = useState<StartLine[] | null>(null)
  const [plan, setPlan] = useState<PlanCity[]>([])
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, startLoading] = useTransition()
  const working = useWorking()
  const building = working.busy

  const segments = useMemo(() => (lines ? deriveSegments(lines) : []), [lines])
  const planned = useMemo(() => (lines ? layoutTrip(lines, plan, departureDate) : []), [lines, plan, departureDate])
  const starts = cityStartDays(segments, plan)
  const days = totalDays(segments, plan)
  const tripLevel = lines ? lines.filter((line) => placeLine(line, segments).kind === 'pre').length : 0

  function chooseTemplate(id: string) {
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
        const result = await buildDays(tripId, templateId, plan)
        setConfirming(false)
        if (result.ok) router.refresh()
        else setError(result.error === 'notEmpty' ? t.notEmpty : `${t.failed}${result.detail ? ` (${result.detail})` : ''}`)
      } catch (thrown) {
        // The request itself died (a Worker limit, the network): say so rather than go quiet,
        // and reload so a partly built trip shows its lines and the clear-and-restart option.
        setConfirming(false)
        setError(`${t.failed} (${thrown instanceof Error ? thrown.message : String(thrown)})`)
        router.refresh()
      }
    })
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

      {loading && <p className="mt-4 text-sm text-iwb-charcoal/70">{t.loading}</p>}

      {lines && segments.length === 0 && <p className="mt-4 text-sm text-red-700">{t.noStays}</p>}

      {lines && segments.length > 0 && (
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
                    {city.segment === null && ` · ${t.swappedHint}`}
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
                  <IconButton label={t.remove} onClick={() => remove(index)} disabled={plan.length === 1}>
                    ×
                  </IconButton>
                </div>
              </li>
            ))}
          </ol>

          {!departureDate && <p className="mt-3 text-xs text-iwb-charcoal/70">{t.noDeparture}</p>}

          <div className="mt-5 flex items-center justify-between gap-4">
            <span className="text-sm text-iwb-charcoal">{t.summary(planned.length, days)}</span>
            <button
              type="button"
              className="iwb-button"
              onClick={() => setConfirming(true)}
              disabled={building || planned.length === 0}
            >
              {t.buildDays}
            </button>
          </div>

          {confirming && (
            <div className="mt-4 rounded-2xl border border-iwb-apricot bg-white p-4">
              <p className="font-semibold text-iwb-green">{t.confirmTitle(planned.length)}</p>
              <p className="mt-1 text-sm text-iwb-charcoal/80">{t.confirmBody}</p>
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
