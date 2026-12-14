'use client'

import { useRouter } from 'next/navigation'

import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import { safeHtml } from '@/lib/preview'
import type { SummaryState } from '@/lib/trip-summary'
import { writeTripSummaryAction } from './actions'

interface Props {
  tripId: string
  /** The summary the app would write; null when the trip has no stays yet. */
  html: string | null
  current: string | null
  state: SummaryState
  upToDate: boolean
  hasConfig: boolean
  canWrite: boolean
}

/**
 * The journey summary at the top of the client's digital itinerary (lib/trip-summary.ts): what
 * the app would write, what the itinerary shows now, and "Write trip summary". Send itinerary
 * writes it too, but never over a summary edited by hand; here the builder can replace one.
 */
export function SummaryPanel({ tripId, html, current, state, upToDate, hasConfig, canWrite }: Props) {
  const t = useStrings().preview
  const working = useWorking()
  const router = useRouter()

  function write() {
    const replace = state === 'edited'
    if (replace && !window.confirm(t.summaryEdited)) return
    void working.run(t.summaryWrite, async () => {
      const result = await writeTripSummaryAction(tripId, replace)
      if (!result.ok) working.toast(result.error, 'error')
      else if (result.status === 'written') {
        working.toast(t.summaryWritten)
        router.refresh()
      } else if (result.status === 'upToDate') working.toast(t.summaryUpToDate)
      else if (result.status === 'noConfig') working.toast(t.summaryNoConfig, 'error')
      else if (result.status === 'empty') working.toast(t.summaryEmpty, 'error')
      else working.toast(t.summaryEdited, 'error')
    })
  }

  return (
    <section className="mt-8 rounded-3xl border border-iwb-sand bg-white px-6 py-6">
      <h2 className="font-display text-xl text-iwb-green">{t.summaryTitle}</h2>
      <p className="mt-1 text-sm text-iwb-charcoal/70">{t.summaryHint}</p>
      {html ? (
        <div className="mt-4 space-y-2 text-sm text-iwb-charcoal/90" dangerouslySetInnerHTML={{ __html: safeHtml(html) }} />
      ) : (
        <p className="mt-4 text-sm text-iwb-charcoal/70">{t.summaryEmpty}</p>
      )}
      {!hasConfig && <p className="mt-4 text-sm text-red-700">{t.summaryNoConfig}</p>}
      {hasConfig && current && !upToDate && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-iwb-charcoal/70">{t.summaryCurrent}</summary>
          <div className="mt-2 space-y-2 text-iwb-charcoal/80" dangerouslySetInnerHTML={{ __html: safeHtml(current) }} />
        </details>
      )}
      {hasConfig && html && canWrite && (
        upToDate ? (
          <p className="mt-4 text-xs text-iwb-charcoal/60">✓ {t.summaryUpToDate}</p>
        ) : (
          <button
            type="button"
            disabled={working.busy}
            onClick={write}
            className="mt-4 rounded-full bg-iwb-green px-5 py-2 font-button font-bold text-xs uppercase tracking-widest text-iwb-canvas disabled:opacity-40"
          >
            {state === 'edited' ? t.summaryRewrite : t.summaryWrite}
          </button>
        )
      )}
    </section>
  )
}
