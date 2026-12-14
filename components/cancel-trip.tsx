'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { cancelTrip } from '@/app/my-work/actions'
import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'

/** "Cancel whole trip" on the Bookings tab, for liaison and owners (spec section H). */
export function CancelTrip({ tripId, openLines }: { tripId: string; openLines: number }) {
  const all = useStrings()
  const t = all.booking.cancel
  const working = useWorking()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  if (openLines === 0) return null
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-red-700 underline underline-offset-2 hover:text-red-900">
        {t.trip}
      </button>
    )
  }
  return (
    <section aria-label={t.tripTitle} className="mt-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm">
      <h3 className="font-semibold text-red-900">{t.tripTitle}</h3>
      <label className="mt-2 block max-w-md">
        <span className="text-[11px] uppercase tracking-wider text-red-900/70">{t.reason}</span>
        <input value={reason} maxLength={150} onChange={(e) => setReason(e.target.value)} className="mt-0.5 w-full rounded-full border border-iwb-sand bg-white px-3 py-1.5" />
      </label>
      <p className="mt-1 text-xs text-red-900/80">{t.tripHint}</p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={working.busy || !reason.trim()}
          onClick={() => {
            if (!window.confirm(t.tripConfirm(openLines))) return
            void working.run(all.working.saving, async () => {
              const result = await cancelTrip(tripId, reason).catch(() => ({ ok: false as const, error: all.errors.saveFailed }))
              if (!result.ok) {
                working.toast(result.error, 'error')
                return
              }
              working.toast(t.tripDone(result.cancelled))
              setOpen(false)
              router.refresh()
            })
          }}
          className="rounded-full bg-red-700 px-4 py-1.5 font-button font-bold text-sm text-white hover:opacity-90 disabled:opacity-50"
        >
          {t.tripTitle}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1.5 text-sm text-red-900/80 hover:bg-white">
          {all.work.cancel}
        </button>
      </div>
    </section>
  )
}
