'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import { saveTravelerNeedsAction, saveTripFlagsAction } from './actions'

export interface EditableFlag {
  key: string
  icon: string
  label: string
  on: boolean
  detail: string
}

/**
 * Trip-level traveller flags: tick a flag for the whole party and add a detail ("gluten free").
 * Saved to the trip's Traveler Flags and Traveler Flag Notes fields.
 */
export function TripFlagEditor({ tripId, flags, canEdit }: { tripId: string; flags: EditableFlag[]; canEdit: boolean }) {
  const t = useStrings().travelerFlags
  const router = useRouter()
  const working = useWorking()
  const [state, setState] = useState(() => Object.fromEntries(flags.map((f) => [f.key, { on: f.on, detail: f.detail }])))
  const [dirty, setDirty] = useState(false)

  const change = (key: string, next: Partial<{ on: boolean; detail: string }>) => {
    setState((s) => ({ ...s, [key]: { ...s[key], ...next } }))
    setDirty(true)
  }

  const save = () =>
    void working.run(t.saving, async () => {
      const result = await saveTripFlagsAction(tripId, state)
      if (result.ok) {
        setDirty(false)
        working.toast(t.saved)
        router.refresh()
      } else working.toast(`${t.failed} ${result.error}`, 'error')
    })

  return (
    <section className="iwb-card mb-6">
      <h2 className="font-display text-xl text-iwb-green">{t.tripTitle}</h2>
      <p className="mb-4 mt-1 text-sm text-iwb-charcoal/70">{t.tripHint}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {flags.map((flag) => {
          const value = state[flag.key]
          const id = `flag-${flag.key}`
          return (
            <li key={flag.key} className="flex items-center gap-2 rounded-2xl border border-iwb-sand px-3 py-2">
              <input
                id={id}
                type="checkbox"
                checked={value.on || value.detail.trim().length > 0}
                disabled={!canEdit || working.busy}
                onChange={(e) => change(flag.key, e.target.checked ? { on: true } : { on: false, detail: '' })}
                className="h-4 w-4"
              />
              <label htmlFor={id} className="flex w-44 shrink-0 items-center gap-1 text-sm text-iwb-green">
                <span aria-hidden>{flag.icon}</span>
                {flag.label}
              </label>
              <input
                type="text"
                value={value.detail}
                disabled={!canEdit || working.busy}
                maxLength={200}
                aria-label={`${flag.label}: ${t.detail}`}
                placeholder={t.detailPlaceholder}
                onChange={(e) => change(flag.key, { detail: e.target.value })}
                className="min-w-0 flex-1 rounded-lg border border-iwb-sand px-2 py-1 text-sm"
              />
            </li>
          )
        })}
      </ul>
      {canEdit && (
        <div className="mt-4 flex items-center gap-3">
          <button type="button" className="iwb-button" disabled={!dirty || working.busy} onClick={save}>
            {t.save}
          </button>
          {dirty && <span className="text-xs text-amber-700">{t.unsaved}</span>}
        </div>
      )}
    </section>
  )
}

/** One traveller's dietary and mobility answers, inline in the Travelers table. */
export function TravelerNeedsEditor({
  tripId,
  memberId,
  name,
  dietary,
  mobility,
  canEdit,
}: {
  tripId: string
  memberId: string
  name: string
  dietary: string
  mobility: string
  canEdit: boolean
}) {
  const t = useStrings().travelerFlags
  const router = useRouter()
  const working = useWorking()
  const [values, setValues] = useState({ dietary, mobility })
  const dirty = values.dietary !== dietary || values.mobility !== mobility

  const save = () =>
    void working.run(t.saving, async () => {
      const result = await saveTravelerNeedsAction(tripId, memberId, values.dietary, values.mobility)
      if (result.ok) {
        working.toast(t.savedTraveler)
        router.refresh()
      } else working.toast(`${t.failed} ${result.error}`, 'error')
    })

  if (!canEdit) {
    return (
      <span className="text-iwb-charcoal/80">
        {[dietary && `🍽 ${dietary}`, mobility && `♿ ${mobility}`].filter(Boolean).join(' · ') || '—'}
      </span>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="text"
        value={values.dietary}
        aria-label={`${name}: ${t.dietary}`}
        placeholder={`🍽 ${t.dietary}`}
        disabled={working.busy}
        onChange={(e) => setValues((v) => ({ ...v, dietary: e.target.value }))}
        className="w-40 rounded-lg border border-iwb-sand px-2 py-1 text-sm"
      />
      <input
        type="text"
        value={values.mobility}
        aria-label={`${name}: ${t.mobility}`}
        placeholder={`♿ ${t.mobility}`}
        disabled={working.busy}
        onChange={(e) => setValues((v) => ({ ...v, mobility: e.target.value }))}
        className="w-40 rounded-lg border border-iwb-sand px-2 py-1 text-sm"
      />
      {dirty && (
        <button type="button" className="iwb-button px-3 py-1 text-xs" disabled={working.busy} onClick={save}>
          {t.saveTraveler}
        </button>
      )}
    </div>
  )
}