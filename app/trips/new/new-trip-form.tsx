'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import { checkNewTrip, defaultTripName, type NewTripInput, type NewTripProblem } from '@/lib/new-trip'
import type { ClientMatch } from '@/lib/salesforce/new-trip'
import { createTripAction, findClients } from './actions'

const input = 'mt-1 w-full rounded-full border border-iwb-sand px-4 py-1.5 text-sm'

export function NewTripForm({ owners, me }: { owners: Array<{ id: string; name: string }>; me: string }) {
  const t = useStrings().newTrip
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
  const [adults, setAdults] = useState(2)
  const [children, setChildren] = useState(0)
  const [cities, setCities] = useState('')
  const [ownerId, setOwnerId] = useState(me)
  const [problem, setProblem] = useState<NewTripProblem | null>(null)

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
            <input type="date" required value={departureDate} onChange={(e) => setDeparture(e.target.value)} className={input} />
          </label>
          <label className="block text-sm">
            <span className="text-xs text-iwb-charcoal/70">{t.return}</span>
            <input type="date" required value={returnDate} min={departureDate || undefined} onChange={(e) => setReturn(e.target.value)} className={input} />
          </label>
        </div>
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