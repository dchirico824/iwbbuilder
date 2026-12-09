'use client'

import { useState, useTransition } from 'react'

import { BOOKING_STAGES, type BookingDetail, type BookingStage } from '@/lib/salesforce/booking-types'
import { strings } from '@/lib/i18n'
import { moveStage, saveNote } from '@/app/my-work/actions'

/**
 * The booking drawer: where a booker moves a line through its stages.
 *
 * The due date is shown but never edited. `IWB_Booking_Stage_Due_Date` recomputes it from
 * the stage on save, so after a stage change this takes the re-read record the server
 * action returns rather than updating optimistically — the whole point of phase 2b is that
 * the booker sees the rule's answer, not the app's guess.
 */
export function BookingDrawer({
  booking,
  onClose,
}: {
  booking: BookingDetail
  onClose: () => void
}) {
  const t = strings()
  const [current, setCurrent] = useState(booking)
  const [note, setNote] = useState(booking.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function changeStage(stage: BookingStage) {
    setError(null)
    startTransition(async () => {
      try {
        const updated = await moveStage(current.id, stage)
        if (updated) setCurrent(updated)
      } catch {
        setError(t.errors.saveFailed)
      }
    })
  }

  function commitNote() {
    if (note === (current.note ?? '')) return
    setError(null)
    startTransition(async () => {
      try {
        await saveNote(current.id, note)
        setCurrent({ ...current, note })
      } catch {
        setError(t.errors.saveFailed)
      }
    })
  }

  return (
    <aside className="fixed inset-y-0 right-0 z-10 w-full max-w-md overflow-y-auto border-l border-iwb-sand bg-white shadow-xl">
      <header className="flex items-start justify-between border-b border-iwb-sand p-4">
        <div>
          <h2 className="font-medium">{current.taskTitle ?? current.name}</h2>
          <p className="text-sm text-iwb-charcoal/70">{current.tripName}</p>
        </div>
        <button onClick={onClose} className="text-iwb-charcoal/50 hover:text-iwb-green" aria-label="Close">
          ×
        </button>
      </header>

      <div className="space-y-5 p-4 text-sm">
        <div>
          <label htmlFor="stage" className="block text-xs font-medium uppercase tracking-wide text-iwb-charcoal/70">
            {t.booking.stage}
          </label>
          <select
            id="stage"
            value={current.stage ?? ''}
            disabled={pending}
            onChange={(event) => changeStage(event.target.value as BookingStage)}
            className="mt-1 w-full rounded-2xl border border-iwb-sand px-2 py-1 disabled:opacity-50"
          >
            {BOOKING_STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {stage}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-xs font-medium uppercase tracking-wide text-iwb-charcoal/70">
            {t.booking.dueDate}
          </span>
          <p className="mt-1">
            {pending ? t.booking.saving : (current.dueDate ?? t.booking.noDueDate)}
          </p>
          <p className="text-xs text-iwb-charcoal/50">{t.booking.dueDateOwnedBySalesforce}</p>
        </div>

        <Field label={t.booking.supplier} value={current.supplierName} />
        <Field label={t.booking.serviceDate} value={current.serviceDate} />
        <Field label={t.booking.contact} value={current.supplierContact} />

        <div>
          <label htmlFor="note" className="block text-xs font-medium uppercase tracking-wide text-iwb-charcoal/70">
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
            className="mt-1 w-full rounded-2xl border border-iwb-sand px-2 py-1 disabled:opacity-50"
          />
        </div>

        {current.finalDetails && (
          <div>
            <span className="block text-xs font-medium uppercase tracking-wide text-iwb-charcoal/70">
              {t.booking.finalDetails}
            </span>
            {/* Authored by the IWB team in Salesforce, not user input. */}
            <div
              className="mt-1 text-iwb-charcoal/80"
              dangerouslySetInnerHTML={{ __html: current.finalDetails }}
            />
          </div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </aside>
  )
}

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div>
      <span className="block text-xs font-medium uppercase tracking-wide text-iwb-charcoal/70">{label}</span>
      <p className="mt-1 text-iwb-charcoal">{value}</p>
    </div>
  )
}
