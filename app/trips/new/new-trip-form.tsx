'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import { checkNewTrip, defaultTripName, type NewTripInput, type NewTripProblem } from '@/lib/new-trip'
import type { ClientMatch } from '@/lib/salesforce/new-trip'
import { createTripAction, findClients, readCallsForNewTrip } from './actions'
import { FathomCallPicker, draftHandoffKey, type FathomCallSummary } from '@/components/fathom-call-picker'
import { addDays } from '@/lib/build-layout'
import { EXPECTED_MS } from '@/lib/work-timing'
import type { CallSourceInfo } from '@/lib/fathom-calls'
import type { MatchedDraft } from '@/lib/transcript-draft'

const input = 'mt-1 w-full rounded-full border border-iwb-sand px-4 py-1.5 text-sm'

export function NewTripForm({ owners, me, calls }: { owners: Array<{ id: string; name: string }>; me: string; calls: FathomCallSummary[] }) {
  const all = useStrings()
  const t = all.newTrip
  const tc = all.build.start.call
  const router = useRouter()
  const working = useWorking()

  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<ClientMatch[] | null>(null)
  const [chosen, setChosen] = useState<ClientMatch | null>(null)
  const [fresh, setFresh] = useState({ firstName: '', lastName: '', email: '', phone: '' })
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [departureDate, setDeparture] = useState('')
  const [returnDate, setReturn] = useState('')
  // Derek (Dec 16 2026): when the call gives no exact first day, the return follows the departure
  // by the drafted nights until the builder sets it.
  const [returnTouched, setReturnTouched] = useState(false)
  const [adults, setAdults] = useState(2)
  const [children, setChildren] = useState(0)
  const [cities, setCities] = useState('')
  const [ownerId, setOwnerId] = useState(me)
  const [problem, setProblem] = useState<NewTripProblem | null>(null)
  // "From Fathom calls" (Peter, Dec 15 2026): pick calls, read them, and the form fills in.
  const [selectedCalls, setSelectedCalls] = useState<number[]>([])
  const [callDraft, setCallDraft] = useState<{ draft: MatchedDraft; source: CallSourceInfo } | null>(null)
  const [callError, setCallError] = useState<string | null>(null)
  const reading = working.busy

  function readCalls() {
    setCallError(null)
    void working.run(all.working.readingCalls, async () => {
      const result = await readCallsForNewTrip(selectedCalls).catch((thrown) => ({ ok: false as const, error: 'failed' as const, detail: thrown instanceof Error ? thrown.message : String(thrown) }))
      if (!result.ok) {
        setCallError(result.error === 'gone' ? tc.gone : `${tc.failed}${result.detail ? ` (${result.detail})` : ''}`)
        return
      }
      const { draft } = result
      setCallDraft({ draft: result.draft, source: result.source })
      if (result.missing.length) setCallError(tc.someMissing(result.missing.join(', ')))
      if (result.client) setChosen(result.client)
      else if (result.newClient) setFresh((f) => ({ ...f, ...result.newClient }))
      const nights = draft.plan.reduce((sum, city) => sum + city.nights, 0)
      const start = draft.departureDate ?? departureDate
      if (draft.departureDate) setDeparture(draft.departureDate)
      if (start && nights > 0) {
        setReturn(addDays(start, nights))
        setReturnTouched(false)
      }
      if (draft.adults !== null) setAdults(Math.max(1, draft.adults))
      if (draft.children !== null) setChildren(draft.children)
      if (draft.plan.length) setCities(draft.plan.map((city) => city.whereToGoName).join(', '))
    }, { expectedMs: EXPECTED_MS.readCalls, steps: all.working.steps.read })
  }

  const callNights = callDraft ? callDraft.draft.plan.reduce((sum, city) => sum + city.nights, 0) : 0
  function changeDeparture(value: string) {
    setDeparture(value)
    if (value && callNights > 0 && !returnTouched) setReturn(addDays(value, callNights))
  }

  // Search existing clients as the builder types (after a short pause).
  useEffect(() => {
    if (chosen || query.trim().length < 2) {
      setMatches(null)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      findClients(query).then((found) => live && setMatches(found))
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, chosen])

  // The trip name follows the client ("Sarah Jones - Italy") until the builder edits it.
  const clientName = chosen?.name ?? [fresh.firstName, fresh.lastName].map((s) => s.trim()).filter(Boolean).join(' ')
  useEffect(() => {
    if (!nameTouched) setName(defaultTripName(clientName))
  }, [clientName, nameTouched])

  const usingNew = !chosen && (fresh.firstName.trim() !== '' || fresh.lastName.trim() !== '' || fresh.email.trim() !== '')
  const form: NewTripInput = {
    contactId: chosen?.contactId ?? null,
    newClient: chosen ? null : usingNew ? fresh : null,
    name,
    departureDate,
    returnDate,
    adults,
    children,
    cities,
    ownerId,
  }

  function submit() {
    const found = checkNewTrip(form)
    setProblem(found)
    if (found) return
    void working.run(t.creating, async () => {
      const result = await createTripAction(form)
      if (result.ok) {
        // The Build tab picks the calls' draft up from here, so the calls are not read twice.
        if (callDraft) {
          try {
            sessionStorage.setItem(draftHandoffKey(result.tripId), JSON.stringify(callDraft))
          } catch {
            // No session storage: the builder can tick the calls again on the Build tab.
          }
        }
        working.toast(t.created)
        router.push(`/trips/${result.tripId}/build`)
      } else {
        const known = result.error in t.problems
        if (known) setProblem(result.error as NewTripProblem)
        working.toast(known ? t.problems[result.error as NewTripProblem] : `${t.failed} ${result.error}`, 'error')
      }
    })
  }

  return (
    <div className="mt-6 space-y-6">
      <section className="iwb-card">
        <h2 className="font-display text-xl text-iwb-green">{t.fromCallsTitle}</h2>
        <p className="mt-1 text-xs text-iwb-charcoal/70">{t.fromCallsHint}</p>
        <FathomCallPicker
          calls={calls}
          selected={selectedCalls}
          onToggle={(id) => setSelectedCalls((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id].slice(-5)))}
          disabled={reading}
        />
        <button type="button" className="iwb-button-secondary mt-3" onClick={readCalls} disabled={reading || selectedCalls.length === 0}>
          {reading ? tc.reading : t.readCalls(selectedCalls.length)}
        </button>
        {callDraft && (
          <p className="mt-3 rounded-2xl bg-iwb-canvas px-4 py-3 text-sm">
            <span className="font-semibold text-iwb-green">{t.callsRead}</span> {callDraft.draft.summary}
          </p>
        )}
        {callError && <p className="mt-3 text-sm text-red-700">{callError}</p>}
      </section>

      <section className="iwb-card space-y-4">
        <h2 className="font-display text-xl text-iwb-green">{t.clientTitle}</h2>
        {chosen ? (
          <div className="flex items-center gap-3 rounded-2xl bg-iwb-canvas px-4 py-3 text-sm">
            <span className="flex-1">
              <span className="font-semibold text-iwb-green">{chosen.name}</span>
              {chosen.email && <span className="text-iwb-charcoal/70"> · {chosen.email}</span>}
            </span>
            <button type="button" className="text-xs text-iwb-green underline" onClick={() => setChosen(null)}>
              {t.change}
            </button>
          </div>
        ) : (
          <>
            <label className="block text-sm">
              <span className="text-xs text-iwb-charcoal/70">{t.searchLabel}</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchPlaceholder} className={input} />
            </label>
            {matches !== null &&
              (matches.length === 0 ? (
                <p className="text-xs text-iwb-charcoal/70">{t.noMatches}</p>
              ) : (
                <ul className="divide-y divide-iwb-sand rounded-2xl border border-iwb-sand text-sm">
                  {matches.map((m) => (
                    <li key={m.contactId}>
                      <button type="button" className="w-full px-4 py-2 text-left hover:bg-iwb-canvas" onClick={() => setChosen(m)}>
                        <span className="font-semibold text-iwb-green">{m.name}</span>
                        <span className="text-xs text-iwb-charcoal/70"> {[m.email, m.accountName].filter(Boolean).join(' · ')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ))}
            <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.orNew}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['firstName', 'lastName', 'email', 'phone'] as const).map((field) => (
                <label key={field} className="block text-sm">
                  <span className="text-xs text-iwb-charcoal/70">{t[field]}</span>
                  <input
                    type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                    value={fresh[field]}
                    onChange={(e) => setFresh((f) => ({ ...f, [field]: e.target.value }))}
                    className={input}
                  />
                </label>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="iwb-card space-y-4">
        <h2 className="font-display text-xl text-iwb-green">{t.tripTitle}</h2>
        <label className="block text-sm">
          <span className="text-xs text-iwb-charcoal/70">{t.name}</span>
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setNameTouched(true)
            }}
            className={input}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-xs text-iwb-charcoal/70">{t.departure}</span>
            <input type="date" required value={departureDate} onChange={(e) => changeDeparture(e.target.value)} className={input} />
          </label>
          <label className="block text-sm">
            <span className="text-xs text-iwb-charcoal/70">{t.return}</span>
            <input type="date" required value={returnDate} min={departureDate || undefined} onChange={(e) => {
                setReturn(e.target.value)
                setReturnTouched(true)
              }}
              className={input}
            />
          </label>
        </div>
        {callDraft && callNights > 0 && (
          <p className="-mt-2 rounded-2xl bg-iwb-canvas px-4 py-2 text-xs text-iwb-charcoal">
            {t.callDates(callDraft.draft.datesAsSaid ?? callDraft.draft.departureDate ?? '', callNights)}
          </p>
        )}
        <p className="-mt-2 text-xs text-iwb-charcoal/60">{t.datesHint}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-xs text-iwb-charcoal/70">{t.adults}</span>
            <input type="number" min={1} max={50} value={adults} onChange={(e) => setAdults(Number(e.target.value))} className={input} />
          </label>
          <label className="block text-sm">
            <span className="text-xs text-iwb-charcoal/70">{t.children}</span>
            <input type="number" min={0} max={50} value={children} onChange={(e) => setChildren(Number(e.target.value))} className={input} />
          </label>
        </div>
        <label className="block text-sm">
          <span className="text-xs text-iwb-charcoal/70">{t.cities}</span>
          <input value={cities} onChange={(e) => setCities(e.target.value)} placeholder={t.citiesPlaceholder} className={input} />
        </label>
        <label className="block text-sm">
          <span className="text-xs text-iwb-charcoal/70">{t.owner}</span>
          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={input}>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      </section>

      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {t.problems[problem]}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="button" className="iwb-button" disabled={working.busy} onClick={submit}>
          {t.create}
        </button>
        <button type="button" className="iwb-button-secondary" onClick={() => router.push('/')}>
          {t.cancel}
        </button>
      </div>
    </div>
  )
}