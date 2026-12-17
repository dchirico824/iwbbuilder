'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import type { PlanCity } from '@/lib/build-layout'
import type { CallSourceInfo } from '@/lib/fathom-calls'
import type { PlannedTrip } from '@/lib/plan-draft'
import { applyAnswers, defaultAnswers, planChanges, planWarnings, type PlanChanges, type ItemPicks, type PlanAnswers, type PlanItem, type SupplierPick } from '@/lib/trip-plan'
import type { RowKind } from '@/lib/day-view'
import type { MatchedDraft } from '@/lib/transcript-draft'
import { addDays } from '@/lib/build-layout'
import { useStrings } from '@/lib/i18n/client'
import { useWorking } from '@/components/working'
import { EXPECTED_MS } from '@/lib/work-timing'
import { buildPlannedTrip, planFromCall, suppliersFor } from './actions'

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
  // Suppliers picked by name on items no question covers (Derek, Dec 16 2026), "day:index".
  const [picks, setPicks] = useState<ItemPicks>({})
  const [changes, setChanges] = useState('')
  /** What the last "Change the plan" changed, highlighted until the next one (Peter, Dec 17 2026). */
  const [updated, setUpdated] = useState<PlanChanges | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buildError, setBuildError] = useState<string | null>(null)
  const planning = working.busy

  /** Plan the days, or with `revise` plan again with the builder's typed changes ("Change the plan"). */
  function plan(revise = false) {
    setError(null)
    void working.run(revise ? all.working.changingPlan : all.working.planningDays, async () => {
      try {
        const current = revise && planned ? applyAnswers(planned.result.plan, answers, picks) : null
        const result = await planFromCall(tripId, {
          source: call.source,
          route,
          draft: call.draft,
          revise: current ? { plan: current, instructions: changes } : null,
        })
        if (result.ok) {
          setPlanned({ result: result.planned, sources: result.sources, missing: result.missing })
          setUpdated(current ? planChanges(current, result.planned.plan) : null)
          // The planner's pick is the first option: start with it chosen (Derek, Dec 16 2026).
          setAnswers(defaultAnswers(result.planned.plan))
          setPicks({})
          if (revise) setChanges('')
        } else setError(result.error === 'gone' ? t.noSource : `${t.failed}${result.detail ? ` (${result.detail})` : ''}`)
      } catch (thrown) {
        setError(`${t.failed} (${thrown instanceof Error ? thrown.message : String(thrown)})`)
      }
    }, { expectedMs: EXPECTED_MS.planDays, steps: all.working.steps.plan })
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
          picks,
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
    }, { expectedMs: EXPECTED_MS.buildPlan, steps: all.working.steps.build })
  }

  const p = planned?.result
  // The completion check follows the answers, so a chosen hotel is no longer "no hotel chosen".
  const applied = useMemo(() => (p ? applyAnswers(p.plan, answers, picks) : null), [p, answers, picks])
  const warnings = useMemo(
    () => (applied ? planWarnings(applied, route.map((c) => ({ name: c.whereToGoName, nights: c.nights }))) : []),
    [applied, route],
  )
  const questionFor = (day: number, index: number) => p?.plan.questions.find((q) => q.day === day && q.itemIndex === index) ?? null
  const open = p ? p.plan.questions.filter((q) => answers[q.id] === undefined || (typeof answers[q.id] === 'object' && !(answers[q.id] as SupplierPick).supplierId)).length : 0

  return (
    <div className="mt-6 rounded-2xl border border-iwb-green bg-white p-4">
      <h3 className="font-display text-base text-iwb-green">{t.title}</h3>
      <p className="mt-1 text-xs text-iwb-charcoal/70">{t.hint}</p>
      <button type="button" className="iwb-button mt-3" onClick={() => plan()} disabled={planning || route.length === 0}>
        {planning ? t.planning : p ? t.again : t.plan}
      </button>
      {error && !p && <p className="mt-3 text-sm text-red-700">{error}</p>}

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
                      <OtherSupplier
                        name={q.id}
                        kind={p.plan.days.find((d) => d.day === q.day)?.items[q.itemIndex ?? -1]?.kind ?? 'tour'}
                        value={typeof answers[q.id] === 'object' ? (answers[q.id] as SupplierPick) : null}
                        onPick={(pick) => setAnswers((a) => ({ ...a, [q.id]: pick }))}
                        selected={typeof answers[q.id] === 'object'}
                        onSelect={() => setAnswers((a) => ({ ...a, [q.id]: typeof a[q.id] === 'object' ? a[q.id] : ({ supplierId: '', name: '' } as SupplierPick) }))}
                      />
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
            {updated && (
              <div className="mt-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs text-iwb-charcoal">
                <div className="font-semibold">{t.updatedSummary(updated.changed.size + updated.retitled.size, updated.removed.length)}</div>
                {updated.removed.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-iwb-charcoal/80">
                    {updated.removed.map((r, i) => (
                      <li key={i}>{t.updatedRemoved(`${t.day(r.day)}: ${r.title}`)}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <ol className="mt-2 space-y-2">
              {(applied ?? p.plan).days.map((d) => (
                <li key={d.day} className="rounded-2xl bg-iwb-canvas px-4 py-2">
                  <div className={`font-semibold text-iwb-green ${updated?.retitled.has(d.day) ? 'rounded bg-amber-100 px-1' : ''}`}>
                    {t.day(d.day)}
                    {departureDate ? ` · ${addDays(departureDate, d.day - 1)}` : ''}
                    {d.title ? ` · ${d.title}` : d.city ? ` · ${d.city}` : ''}
                  </div>
                  <ul className="mt-1 space-y-0.5">
                    {d.items.map((item, index) => (
                      <li key={index} className={updated?.changed.has(`${d.day}:${index}`) ? '-mx-1 rounded bg-amber-100 px-1' : undefined}>
                        {updated?.changed.has(`${d.day}:${index}`) && <span className="mr-1 rounded bg-amber-300 px-1 text-[10px] font-bold uppercase text-iwb-charcoal">{t.updatedBadge}</span>}
                        <span className="text-xs uppercase tracking-wide text-iwb-charcoal/60">{t.kinds[item.kind]}</span> {item.title}
                        {item.kind === 'hotel' && item.nights ? ` (${all.trip.nights(item.nights)})` : ''}
                        {(item.from || item.to) && <span className="text-iwb-charcoal/70"> · {[item.from, item.to].filter(Boolean).join(' → ')}</span>}
                        {item.startTime && <span className="text-iwb-charcoal/70"> · {item.startTime}{item.endTime ? `–${item.endTime}` : ''}</span>}
                        {item.kind === 'transfer' && item.libraryName && <span className="ml-2 text-xs text-iwb-green">{item.libraryName}</span>}
                        {item.clientText && <span className="block text-xs text-iwb-charcoal/60">{item.clientText}</span>}
                        {['hotel', 'tour', 'dinner_reservation'].includes(item.kind) && (
                          <span className={`ml-2 text-xs ${item.libraryId || item.supplierId ? 'text-iwb-green' : 'text-red-700'}`}>
                            {item.libraryId ? t.inLibrary : item.supplierId ? t.supplierPicked : t.notLibrary}
                          </span>
                        )}
                        {item.arranged && !item.libraryId && SUPPLIER_KIND[item.kind] && !questionFor(d.day, index) && (
                          <ItemSupplier
                            kind={item.kind}
                            value={picks[`${d.day}:${index}`] ?? null}
                            onPick={(pick) => setPicks((all) => ({ ...all, [`${d.day}:${index}`]: pick }))}
                          />
                        )}
                        {!item.arranged && <span className="ml-2 text-xs text-iwb-charcoal/60">{t.independent}</span>}
                        {item.optional && <span className="ml-2 rounded bg-iwb-sand px-1 text-xs text-iwb-green">{t.optional}</span>}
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

          <div className="rounded-2xl border border-iwb-sand p-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.reviseTitle}</h4>
            <p className="mt-1 text-xs text-iwb-charcoal/70">{t.reviseHint}</p>
            <textarea
              value={changes}
              onChange={(event) => setChanges(event.target.value)}
              rows={3}
              placeholder={t.revisePlaceholder}
              className="mt-2 w-full rounded-2xl border border-iwb-sand bg-white px-4 py-2 text-sm"
            />
            <button type="button" className="iwb-button-secondary mt-2" onClick={() => plan(true)} disabled={planning || changes.trim().length === 0}>
              {planning ? t.revising : t.revise}
            </button>
            {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          </div>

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

/** Which supplier list a plan item searches. */
const SUPPLIER_KIND: Partial<Record<PlanItem['kind'], RowKind>> = { hotel: 'stay', transfer: 'car', tour: 'tour', dinner_reservation: 'tour' }

/** Search suppliers by name (all cities), for "Other supplier…" and "Pick a supplier". */
function SupplierSearch({ kind, onPick }: { kind: PlanItem['kind']; onPick: (pick: SupplierPick) => void }) {
  const t = useStrings().build.start.plan
  const [text, setText] = useState('')
  const [found, setFound] = useState<Array<{ id: string; name: string; city: string | null }> | null>(null)
  const [searching, start] = useTransition()
  function search(value: string) {
    setText(value)
    if (value.trim().length < 2) return setFound(null)
    start(async () => setFound(await suppliersFor(SUPPLIER_KIND[kind] ?? 'tour', null, value.trim()).catch(() => [])))
  }
  return (
    <div className="mt-1 pl-6">
      <input
        type="search"
        autoFocus
        value={text}
        onChange={(event) => search(event.target.value)}
        placeholder={t.supplierPlaceholder}
        className="w-full max-w-sm rounded-full border border-iwb-sand bg-white px-3 py-1 text-sm"
      />
      {searching && <p className="text-xs text-iwb-charcoal/60">{t.searching}</p>}
      {found && found.length === 0 && <p className="text-xs text-iwb-charcoal/60">{t.noSuppliers}</p>}
      {found && found.length > 0 && (
        <ul className="mt-1 max-w-sm divide-y divide-iwb-sand rounded-2xl border border-iwb-sand bg-white text-sm">
          {found.slice(0, 8).map((s) => (
            <li key={s.id}>
              <button type="button" className="w-full px-3 py-1 text-left hover:bg-iwb-canvas" onClick={() => onPick({ supplierId: s.id, name: s.name })}>
                {s.name}
                {s.city && <span className="text-xs text-iwb-charcoal/60"> · {s.city}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** "Other supplier…" under a question's options. */
function OtherSupplier({
  name,
  kind,
  value,
  selected,
  onSelect,
  onPick,
}: {
  name: string
  kind: PlanItem['kind']
  value: SupplierPick | null
  selected: boolean
  onSelect: () => void
  onPick: (pick: SupplierPick) => void
}) {
  const t = useStrings().build.start.plan
  return (
    <div>
      <label className="flex items-center gap-2">
        <input type="radio" name={name} checked={selected} onChange={onSelect} />
        {value?.supplierId ? t.otherPicked(value.name) : t.other}
      </label>
      {selected && !value?.supplierId && <SupplierSearch kind={kind} onPick={onPick} />}
    </div>
  )
}

/** "Pick a supplier" on an item that is not in the library and has no question. */
function ItemSupplier({ kind, value, onPick }: { kind: PlanItem['kind']; value: SupplierPick | null; onPick: (pick: SupplierPick) => void }) {
  const t = useStrings().build.start.plan
  const [open, setOpen] = useState(false)
  if (value && !open)
    return (
      <span className="ml-2 text-xs">
        {t.otherPicked(value.name)}{' '}
        <button type="button" className="text-iwb-green underline" onClick={() => setOpen(true)}>
          {t.changeSupplier}
        </button>
      </span>
    )
  return open ? (
    <SupplierSearch
      kind={kind}
      onPick={(pick) => {
        onPick(pick)
        setOpen(false)
      }}
    />
  ) : (
    <button type="button" className="ml-2 text-xs text-iwb-green underline" onClick={() => setOpen(true)}>
      {t.pickSupplier}
    </button>
  )
}
