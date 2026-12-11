'use client'
import type { RaisedTravelerFlag } from '@/lib/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'

import { useState } from 'react'

import { useWorking } from '@/components/working'

import type { BookingDetail, BookingStage } from '@/lib/salesforce/booking-types'
import { SIDE_STAGES, componentIcon, isTbdSupplier, stepper } from '@/lib/my-work'
import { ComponentIconTile } from '@/components/component-icon'
import { useStrings } from '@/lib/i18n/client'
import { moveStage, saveNote } from '@/app/my-work/actions'

/**
 * The booking drawer: where a booker moves a line through its stages. A side panel beside
 * the queue, after the task app prototype: the facts, a TBD / research note when relevant,
 * the booking path as a stepper (click a step to move there), the pause states, the note.
 *
 * The due date is shown but never edited. `IWB_Booking_Stage_Due_Date` recomputes it from
 * the stage on save, so after a stage change this takes the re-read record the server
 * action returns rather than updating optimistically — the booker sees the rule's answer,
 * not the app's guess.
 */
export function BookingDrawer({
  booking,
  onClose,
  flags = [],
}: {
  booking: BookingDetail
  onClose: () => void
  /** Traveller flags that matter for this line (already filtered by its type). */
  flags?: readonly RaisedTravelerFlag[]
}) {
  const t = useStrings()
  const w = t.work
  const [current, setCurrent] = useState(booking)
  const [note, setNote] = useState(booking.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const working = useWorking()
  const pending = working.busy

  function changeStage(stage: BookingStage) {
    if (stage === current.stage) return
    setError(null)
    void working.run(t.working.updatingStage, async () => {
      try {
        const updated = await moveStage(current.id, stage)
        if (updated) setCurrent(updated)
        working.toast(t.working.saved)
      } catch {
        setError(t.errors.saveFailed)
        working.toast(t.errors.saveFailed, 'error')
      }
    })
  }

  function commitNote() {
    if (note === (current.note ?? '')) return
    setError(null)
    void working.run(t.working.saving, async () => {
      try {
        await saveNote(current.id, note)
        setCurrent({ ...current, note })
        working.toast(t.working.saved)
      } catch {
        setError(t.errors.saveFailed)
        working.toast(t.errors.saveFailed, 'error')
      }
    })
  }

  const facts: Array<[string, string | null]> = [
    [t.booking.stage, current.stage],
    // At Book the date is the Book by date; the rule it came from shows beside it (read-only).
    [
      current.stage === 'Book' ? t.booking.bookBy : t.booking.dueDate,
      pending
        ? t.booking.saving
        : (current.dueDate ?? t.booking.noDueDate) + (current.stage === 'Book' && current.bookByRule ? ` · ${current.bookByRule}` : ''),
    ],
    [t.booking.supplier, current.supplierName],
    [t.booking.serviceDate, current.serviceDate],
    [w.city, current.whereToGoName],
    [t.booking.contact, current.supplierContact],
  ]

  return (
    <aside
      aria-label={current.taskTitle ?? current.name}
      className="flex w-full min-w-0 flex-[1_1_380px] flex-col gap-4 rounded-3xl border border-iwb-sand bg-white p-5 lg:sticky lg:top-4 lg:max-w-[520px]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <ComponentIconTile kind={componentIcon(current.componentType)} label={current.componentType} large />
          <span className="rounded bg-iwb-sand px-1.5 text-[11px] font-semibold text-iwb-green">{current.componentType}</span>
          <TravelerFlagRow flags={flags} labels />
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={w.close}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-iwb-green hover:bg-iwb-canvas"
        >
          ×
        </button>
      </div>

      <div>
        <h2 className="font-display text-xl leading-tight text-iwb-green">{current.taskTitle ?? current.name}</h2>
        <p className="mt-1 text-sm text-iwb-charcoal/70">{current.tripName}</p>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{label}</dt>
              <dd className="mt-0.5 break-words font-medium">{value}</dd>
            </div>
          ))}
      </dl>
      <p className="-mt-2 text-xs text-iwb-charcoal/50">{t.booking.dueDateOwnedBySalesforce}</p>

      {isTbdSupplier(current.supplierName) && (
        <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <b className="block">{w.tbdTitle}</b>
          {w.tbdNote}
        </div>
      )}
      {current.needsResearch && <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">{w.researchNote}</div>}

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{w.path}</h3>
        <ol className="ml-2 mt-2 border-l-2 border-iwb-sand">
          {stepper(current.stage).map((step) => (
            <li key={step.stage}>
              <button
                type="button"
                disabled={pending}
                onClick={() => changeStage(step.stage as BookingStage)}
                className={`-ml-[9px] flex min-h-9 items-center gap-2.5 text-sm disabled:opacity-60 ${
                  step.state === 'current' ? 'font-bold text-iwb-green' : step.state === 'done' ? 'text-iwb-green' : 'text-iwb-charcoal/70'
                }`}
              >
                <span
                  aria-hidden
                  className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${
                    step.state === 'done'
                      ? 'border-iwb-green bg-iwb-green'
                      : step.state === 'current'
                        ? 'border-[3px] border-iwb-green bg-white'
                        : 'border-iwb-sand bg-white'
                  }`}
                />
                {step.stage}
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{w.sideStates}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SIDE_STAGES.map((stage) => (
            <button
              key={stage}
              type="button"
              disabled={pending}
              onClick={() => changeStage(stage)}
              className={`min-h-9 rounded-full border px-3 text-sm disabled:opacity-60 ${
                current.stage === stage ? 'border-amber-600 bg-amber-100 text-amber-900' : 'border-iwb-sand hover:border-iwb-apricot'
              }`}
            >
              {stage}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="note" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
          {t.booking.note}
        </label>
        <textarea
          id="note"
          value={note}
          disabled={pending}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commitNote}
          placeholder={t.booking.notePlaceholder}
          rows={3}
          className="mt-1 w-full rounded-2xl border border-iwb-sand px-3 py-2 text-sm disabled:opacity-50"
        />
      </div>

      {current.finalDetails && (
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{t.booking.finalDetails}</span>
          {/* Authored by the IWB team in Salesforce, not user input. */}
          <div className="mt-1 text-sm text-iwb-charcoal/80" dangerouslySetInnerHTML={{ __html: current.finalDetails }} />
        </div>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}
    </aside>
  )
}
