'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import type { GlanceRow } from '@/lib/preview'
import { saveAtAGlance } from '../build/actions'

/**
 * The whole trip's At a glance in one list (team notes, Dec 15 2026: "where can we see and edit
 * itinerary at a glance"). Builders edit a line in place; Salesforce keeps an edited line as
 * written (IWBItineraryGlance). Lines with no text, or only their title, are flagged.
 */
export function GlancePanel({ tripId, rows, canWrite }: { tripId: string; rows: GlanceRow[]; canWrite: boolean }) {
  const t = useStrings().preview
  const build = useStrings().build
  const toFix = rows.filter((row) => row.problem).length
  if (rows.length === 0) return null
  return (
    <details className="mt-8 rounded-3xl border border-iwb-sand bg-white px-6 py-5" open={toFix > 0}>
      <summary className="flex cursor-pointer items-baseline justify-between gap-3">
        <span className="font-display text-xl text-iwb-green">{t.glanceTitle}</span>
        <span className={`text-xs font-semibold ${toFix > 0 ? 'text-amber-700' : 'text-iwb-charcoal/60'}`}>{t.glanceToFix(toFix)}</span>
      </summary>
      <p className="mt-1 text-sm text-iwb-charcoal/70">{t.glanceHint}</p>
      <ul className="mt-4 divide-y divide-iwb-sand">
        {rows.map((row, index) => (
          <li key={row.lineId} className="py-3">
            {(index === 0 || rows[index - 1].day !== row.day) && (
              <p className="mb-2 font-display text-sm text-iwb-apricot">{build.day(row.day)}</p>
            )}
            <GlanceLine tripId={tripId} row={row} canWrite={canWrite} />
          </li>
        ))}
      </ul>
    </details>
  )
}

function GlanceLine({ tripId, row, canWrite }: { tripId: string; row: GlanceRow; canWrite: boolean }) {
  const t = useStrings().preview
  const working = useWorking()
  const router = useRouter()
  const [text, setText] = useState(row.text.replace(/\n{2,}/g, '\n'))
  const changed = text.trim() !== row.text.replace(/\n{2,}/g, '\n').trim()

  function save() {
    void working.run(t.glanceSave, async () => {
      const result = await saveAtAGlance(tripId, row.lineId, text)
      if (!result.ok) working.toast(result.error, 'error')
      else {
        working.toast(t.glanceSaved)
        router.refresh()
      }
    })
  }

  return (
    <div>
      <p className="flex items-center gap-2 text-sm font-bold text-iwb-green">
        {row.label}
        {row.problem && (
          <span className="rounded-full bg-amber-50 px-2 text-xs font-semibold text-amber-800">
            {row.problem === 'empty' ? t.glanceEmpty : t.glanceBare}
          </span>
        )}
      </p>
      {canWrite ? (
        <div className="mt-1 flex items-start gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.min(5, Math.max(1, text.split('\n').length))}
            className="w-full rounded-2xl border border-iwb-sand px-3 py-1.5 text-sm"
          />
          {changed && (
            <button type="button" className="iwb-button !px-3 !py-1 text-xs" onClick={save}>
              {t.glanceSave}
            </button>
          )}
        </div>
      ) : (
        <p className="mt-1 whitespace-pre-line text-sm text-iwb-charcoal/80">{row.text}</p>
      )}
    </div>
  )
}
