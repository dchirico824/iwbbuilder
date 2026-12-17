'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'

import { lineLabel, type DayLine } from '@/lib/day-view'
import { intlLocale } from '@/lib/i18n'
import { useLocale, useStrings } from '@/lib/i18n/client'
import {
  checkEntry,
  costFigures,
  CURRENCIES,
  defaultQuantity,
  estimateTotals,
  type CostFigures,
  type Currency,
  type PriceEntry,
  type PricingDay,
} from '@/lib/pricing'
import type { LineCost, LinePricingInfo, TripPricing } from '@/lib/salesforce/pricing'
import { savePricesAction, savePricingDetails } from './actions'
import { SEND_PRICING_EVENT } from '../workflow-bar'
import { canSendPricing } from '@/lib/workflow'
import { useLeaveWarning, useWorking } from '@/components/working'

interface Props {
  tripId: string
  trip: TripPricing
  days: PricingDay[]
  costs: LineCost[]
  info: Record<string, LinePricingInfo>
  rates: Record<string, number>
  canEdit: boolean
}

interface Draft {
  unitCost: string
  quantity: string
  markup: string
  currency: Currency
}

const asCurrency = (value: string | null, fallback: Currency): Currency =>
  (CURRENCIES as readonly string[]).includes(value ?? '') ? (value as Currency) : fallback

export function PricingView({ tripId, trip, days, costs, info, rates, canEdit }: Props) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.pricing
  const w = all.workflow
  const router = useRouter()
  const working = useWorking()
  const busy = working.busy
  // "Saved ✓" survives the remount that follows a save (the page re-reads Sugati's totals).
  const savedKey = `iwb-prices-saved-${tripId}`
  const [justSaved, setJustSaved] = useState(false)
  useEffect(() => {
    const at = Number(sessionStorage.getItem(savedKey) ?? 0)
    if (Date.now() - at > 8000) return
    setJustSaved(true)
    const timer = setTimeout(() => setJustSaved(false), 4000)
    return () => clearTimeout(timer)
  }, [savedKey])
  const tripCurrency = asCurrency(trip.currency, 'USD')
  const money = useMemo(() => {
    const format = new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency: trip.currency })
    return (value: number | null) => (value === null ? '—' : format.format(value))
  }, [trip.currency, locale])

  const costsByLine = useMemo(() => {
    const map = new Map<string, LineCost[]>()
    for (const cost of costs) map.set(cost.lineId, [...(map.get(cost.lineId) ?? []), cost])
    return map
  }, [costs])
  const pricedLines = days.flatMap((day) => day.rows.map((row) => row.line))

  // One editable cost per line: the line's only cost, or a new one. Lines with several costs
  // (set up in Sugati) are shown, not edited.
  const initial = useMemo(() => {
    const drafts: Record<string, Draft> = {}
    for (const line of pricedLines) {
      const lineCosts = costsByLine.get(line.id) ?? []
      if (lineCosts.length > 1) continue
      const cost = lineCosts[0]
      drafts[line.id] = cost
        ? {
            unitCost: cost.unitCost === null ? '' : String(cost.unitCost),
            quantity: cost.quantity === null ? '1' : String(cost.quantity),
            markup: cost.markup === null ? '' : String(cost.markup),
            currency: asCurrency(cost.currency, tripCurrency),
          }
        : {
            unitCost: '',
            quantity: String(defaultQuantity(line, info[line.id]?.rooms ?? null)),
            markup: trip.suggestedMargin === null ? '' : String(trip.suggestedMargin),
            currency: tripCurrency,
          }
    }
    return drafts
    // Built once per mount: the page remounts this view after every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [drafts, setDrafts] = useState(initial)
  const [markupForAll, setMarkupForAll] = useState('')

  const entryFor = (lineId: string): PriceEntry | null => {
    const draft = drafts[lineId]
    if (!draft || draft.unitCost.trim() === '') return null
    const cost = costsByLine.get(lineId)?.[0] ?? null
    return {
      lineId,
      costId: cost?.id ?? null,
      unitCost: Number(draft.unitCost),
      quantity: Number(draft.quantity),
      markup: draft.markup.trim() === '' ? 0 : Number(draft.markup),
      currency: draft.currency,
    }
  }
  const changed = (lineId: string) => {
    const draft = drafts[lineId]
    const before = initial[lineId]
    return Boolean(draft && before) && JSON.stringify(draft) !== JSON.stringify(before) && draft.unitCost.trim() !== ''
  }
  const figuresFor = (lineId: string): CostFigures | null => {
    const entry = entryFor(lineId)
    if (!entry || checkEntry(entry)) return null
    return costFigures({
      unitCost: entry.unitCost,
      quantity: entry.quantity,
      markup: entry.markup,
      costingType: info[lineId]?.costingType ?? 'Markup',
      roe: rates[entry.currency] ?? 1,
    })
  }

  const toSave = pricedLines.filter((line) => changed(line.id)).map((line) => entryFor(line.id)!)
  const problems = toSave.map(checkEntry).filter(Boolean)
  const unpriced = pricedLines.filter((line) => (costsByLine.get(line.id) ?? []).length === 0 && !entryFor(line.id)).length
  const estimate = estimateTotals(
    pricedLines.flatMap((line) => {
      const lineCosts = costsByLine.get(line.id) ?? []
      if (lineCosts.length > 1) {
        return lineCosts.map((cost) => ({ netBooking: cost.net ?? 0, sellBooking: cost.sell ?? 0 }) as CostFigures)
      }
      const figures = figuresFor(line.id)
      return figures ? [figures] : []
    }),
  )

  const dirty = toSave.length > 0
  useLeaveWarning(dirty)

  async function save(confirmed = false) {
    if (!dirty) {
      working.toast(t.nothingToSave)
      return
    }
    const result = await working.run(all.working.savingPrices, () => savePricesAction(tripId, toSave, confirmed))
    if (!result) return
    if (!result.ok && result.confirm) {
      if (window.confirm(t.confirmSigned(trip.stage ?? ''))) await save(true)
      return
    }
    if (!result.ok) {
      working.toast(result.error, 'error')
      return
    }
    working.toast(result.amount === null ? t.savedToast(result.saved) : t.savedToastPrice(result.saved, money(result.amount)))
    sessionStorage.setItem(savedKey, String(Date.now()))
    router.refresh()
  }

  const set = (lineId: string, patch: Partial<Draft>) => setDrafts({ ...drafts, [lineId]: { ...drafts[lineId], ...patch } })
  const marginLabel = (lineId: string) => (info[lineId]?.costingType === 'Margin' ? t.marginType : t.markup)
  const savedSell = (lineId: string) => {
    const lineCosts = costsByLine.get(lineId) ?? []
    return lineCosts.length ? lineCosts.reduce((sum, cost) => sum + (cost.sell ?? 0), 0) : null
  }
  const optionSell = (line: DayLine) => {
    const lineCosts = costsByLine.get(line.id) ?? []
    return lineCosts.length ? lineCosts.reduce((sum, cost) => sum + (cost.sell ?? 0), 0) : null
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <section className="iwb-card">
        <div className="flex flex-wrap items-end gap-6">
          <Figure label={t.tripPrice} value={money(trip.amount)} strong />
          <Figure label={t.netCost} value={money(trip.netCost)} />
          <Figure label={t.margin} value={trip.liveMargin === null ? '—' : `${trip.liveMargin.toFixed(1)} %`} />
          <p className="ml-auto text-xs text-iwb-charcoal/60">{t.sugatiTotals}</p>
          {canEdit && canSendPricing(trip.stage) && (
            <button
              type="button"
              className="iwb-button"
              disabled={busy || dirty}
              title={dirty ? w.saveFirst : undefined}
              onClick={() => {
                if (unpriced > 0 && !window.confirm(w.unpricedConfirm(unpriced))) return
                // The workflow bar owns the send panel (and asks first if the itinerary isn't approved).
                window.dispatchEvent(new Event(SEND_PRICING_EVENT))
              }}
            >
              {dirty ? w.saveFirst : trip.stage === 'Pricing Sent' ? w.resendPricing : w.sendPricingFromPricing}
            </button>
          )}
        </div>
        {trip.marginWarning && <p className="mt-2 text-xs font-semibold text-red-700">{t.marginWarning}</p>}
        {toSave.length > 0 && (
          <p className="mt-3 rounded-xl bg-iwb-apricot/20 px-3 py-2 text-sm text-iwb-green">
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-iwb-apricot" aria-hidden />
            <strong>{t.unsavedChanges}</strong> · {t.estimate}: {money(estimate.sell)} · {t.netCost} {money(estimate.net)}
            {estimate.marginPct !== null && ` · ${t.margin} ${estimate.marginPct.toFixed(1)} %`}
          </p>
        )}
        <p className="mt-3 text-sm font-semibold text-iwb-green">{t.unpriced(unpriced)}</p>
        <p className="mt-1 text-xs text-iwb-charcoal/60">{canEdit ? t.internal : t.readOnly}</p>
        {canEdit && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs text-iwb-charcoal/70">{t.markupForAll}</span>
            <input
              type="number"
              min={0}
              step="0.5"
              value={markupForAll}
              onChange={(e) => setMarkupForAll(e.target.value)}
              className="w-20 rounded-full border border-iwb-sand px-3 py-1"
              aria-label={t.markupForAll}
            />
            <button
              type="button"
              className="iwb-button-secondary !px-3 !py-1 text-xs"
              disabled={markupForAll.trim() === ''}
              onClick={() => {
                const next = { ...drafts }
                for (const line of pricedLines) {
                  const draft = next[line.id]
                  if (draft && (costsByLine.get(line.id) ?? []).length === 0 && draft.markup.trim() === '') next[line.id] = { ...draft, markup: markupForAll }
                }
                setDrafts(next)
              }}
            >
              {t.applyToUnpriced}
            </button>
            {trip.suggestedMargin === null && <span className="text-xs text-iwb-charcoal/60">{t.noMarkupDefault}</span>}
          </div>
        )}
      </section>

      {days.map((day) => (
        <section key={day.day} className="iwb-card">
          <h2 className="font-display text-base text-iwb-green">
            {t.day(day.day)}
            {day.date && <span className="ml-2 text-xs text-iwb-charcoal/60">{day.date}</span>}
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-iwb-charcoal/70">
                  <th className="py-1 pr-2 font-normal">{t.line}</th>
                  <th className="px-2 font-normal">{t.unitCost}</th>
                  <th className="px-2 font-normal">{t.currency}</th>
                  <th className="px-2 font-normal">{t.quantity}</th>
                  <th className="px-2 font-normal">{t.markup}</th>
                  <th className="px-2 text-right font-normal">{t.sell}</th>
                </tr>
              </thead>
              <tbody>
                {day.rows.map(({ line, alternatives }) => {
                  const lineCosts = costsByLine.get(line.id) ?? []
                  const draft = drafts[line.id]
                  const figures = figuresFor(line.id)
                  const entry = entryFor(line.id)
                  const problem = entry && changed(line.id) ? checkEntry(entry) : null
                  const included = savedSell(line.id)
                  return (
                    <tr key={line.id} className="border-t border-iwb-sand align-top">
                      <td className="py-2 pr-2">
                        <span className="block font-semibold text-iwb-green">{lineLabel(line)}</span>
                        <span className="block text-xs text-iwb-charcoal/60">
                          {line.recordTypeName}
                          {line.whereToGoName && ` · ${line.whereToGoName}`}
                        </span>
                        {problem && <span role="alert" className="block text-xs text-red-700">{t.errors[problem]}</span>}
                        <BookingDetails key={`${line.id}-${line.bookingNote ?? ''}-${line.fromTime ?? ''}`} tripId={tripId} line={line} canEdit={canEdit} />
                        {alternatives.length > 0 && (
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer text-iwb-charcoal/70">{t.options(alternatives.length)}</summary>
                            <ul className="mt-1 space-y-0.5">
                              {alternatives.map((alt) => {
                                const sell = optionSell(alt)
                                const base = included ?? figures?.sellBooking ?? null
                                return (
                                  <li key={alt.id} className="flex gap-2">
                                    <span className="min-w-0 flex-1 truncate">{lineLabel(alt)}</span>
                                    <span className="shrink-0 text-iwb-charcoal/70">
                                      {sell === null
                                        ? t.noOptionPrice
                                        : base === null
                                          ? money(sell)
                                          : `${sell - base >= 0 ? '+' : '−'}${money(Math.abs(sell - base))} ${t.optionDiff}`}
                                    </span>
                                  </li>
                                )
                              })}
                            </ul>
                          </details>
                        )}
                      </td>
                      {lineCosts.length > 1 || !draft ? (
                        <td colSpan={4} className="px-2 py-2 text-xs text-iwb-charcoal/70">
                          {t.manyCosts(lineCosts.length)}
                        </td>
                      ) : (
                        <>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={draft.unitCost}
                              disabled={!canEdit || busy}
                              onChange={(e) => set(line.id, { unitCost: e.target.value })}
                              aria-label={`${t.unitCost}: ${lineLabel(line)}`}
                              className="w-28 rounded-full border border-iwb-sand px-3 py-1"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={draft.currency}
                              disabled={!canEdit || busy}
                              onChange={(e) => set(line.id, { currency: e.target.value as Currency })}
                              aria-label={`${t.currency}: ${lineLabel(line)}`}
                              className="rounded-full border border-iwb-sand px-2 py-1"
                            >
                              {CURRENCIES.map((code) => (
                                <option key={code} value={code}>
                                  {code}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={draft.quantity}
                              disabled={!canEdit || busy}
                              onChange={(e) => set(line.id, { quantity: e.target.value })}
                              aria-label={`${t.quantity}: ${lineLabel(line)}`}
                              className="w-16 rounded-full border border-iwb-sand px-3 py-1"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={draft.markup}
                              disabled={!canEdit || busy}
                              onChange={(e) => set(line.id, { markup: e.target.value })}
                              aria-label={`${marginLabel(line.id)}: ${lineLabel(line)}`}
                              title={marginLabel(line.id)}
                              className="w-20 rounded-full border border-iwb-sand px-3 py-1"
                            />
                          </td>
                        </>
                      )}
                      <td className="px-2 py-2 text-right">
                        {changed(line.id) && figures ? (
                          <span className="block text-iwb-green" title={t.sellEstimate}>
                            ≈ {money(figures.sellBooking)}
                          </span>
                        ) : included !== null ? (
                          <span className="block font-semibold text-iwb-green" title={t.saved}>
                            {money(included)}
                          </span>
                        ) : (
                          <span className="block text-xs text-iwb-charcoal/50">{t.notPriced}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {canEdit && (
        <div className="sticky bottom-4 flex justify-end">
          {dirty ? (
            // Unsaved: apricot ring and dot, so it's obvious something still needs saving.
            <button
              type="button"
              className="iwb-button gap-2 shadow-lg ring-2 ring-iwb-apricot ring-offset-2 ring-offset-iwb-canvas"
              onClick={() => save()}
              disabled={busy || problems.length > 0}
            >
              <span className="h-2 w-2 rounded-full bg-iwb-apricot" aria-hidden />
              {busy ? t.saving : `${t.unsavedChanges} · ${t.save} (${toSave.length})`}
            </button>
          ) : (
            // Saved: the same dark green, not faded, with a tick.
            <span className="inline-flex items-center gap-2 rounded-full bg-iwb-green px-5 py-2 font-button text-sm text-iwb-canvas shadow-lg" role="status">
              {justSaved ? t.savedCheck : `✓ ${t.allSaved}`}
            </span>
          )}
        </div>
      )}
    </main>
  )
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <span className="block text-xs uppercase tracking-wide text-iwb-charcoal/60">{label}</span>
      <span className={`block font-display ${strong ? 'text-2xl text-iwb-green' : 'text-lg text-iwb-charcoal'}`}>{value}</span>
    </div>
  )
}

/**
 * Notes and the time for the booker, from the Pricing tab (Derek, Dec 17 2026). Saved on the line
 * itself (Booking Note, From time), so Build, Pricing and the booking task all show the same.
 */
function BookingDetails({ tripId, line, canEdit }: { tripId: string; line: DayLine; canEdit: boolean }) {
  const t = useStrings().pricing.details
  const router = useRouter()
  const [note, setNote] = useState(line.bookingNote ?? '')
  const [time, setTime] = useState((line.fromTime ?? '').slice(0, 5))
  const [state, setState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null })
  const changed = note !== (line.bookingNote ?? '') || time !== (line.fromTime ?? '').slice(0, 5)
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-iwb-green">
        {t.open}
        {(line.bookingNote || line.fromTime) && <span className="text-iwb-charcoal/60"> · {[line.fromTime?.slice(0, 5), line.bookingNote].filter(Boolean).join(' · ')}</span>}
      </summary>
      <div className="mt-1 space-y-1">
        <label className="block">
          <span className="text-iwb-charcoal/70">{t.time}</span>
          <input type="time" value={time} disabled={!canEdit || state.busy} onChange={(e) => setTime(e.target.value)} className="ml-2 rounded-full border border-iwb-sand px-2 py-0.5" />
        </label>
        <label className="block">
          <span className="text-iwb-charcoal/70">{t.note}</span>
          <textarea value={note} maxLength={255} rows={2} disabled={!canEdit || state.busy} onChange={(e) => setNote(e.target.value)} placeholder={t.placeholder} className="mt-0.5 w-full rounded-xl border border-iwb-sand px-2 py-1" />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canEdit || !changed || state.busy}
            onClick={async () => {
              setState({ busy: true, message: null })
              const result = await savePricingDetails(tripId, line.id, note, time)
              setState({ busy: false, message: result.ok ? t.saved : result.error })
              if (result.ok) router.refresh()
            }}
            className="rounded-full border border-iwb-green px-2 py-0.5 font-bold text-iwb-green disabled:opacity-40"
          >
            {t.save}
          </button>
          {state.message && <span className="text-iwb-charcoal/70">{state.message}</span>}
        </div>
        <p className="text-iwb-charcoal/60">{t.hint}</p>
      </div>
    </details>
  )
}
