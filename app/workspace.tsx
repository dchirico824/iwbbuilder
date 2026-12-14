'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

import type { WorkspaceImage, WorkspaceTrip } from '@/lib/salesforce/workspace'
import type { NextAction, WorkGroup } from '@/lib/workspace/priority'
import { intlLocale } from '@/lib/i18n'
import { useLocale, useStrings } from '@/lib/i18n/client'
import type { Locale, Strings } from '@/lib/i18n'
import { TravelerFlagRow } from '@/components/traveler-flag-row'

/**
 * My Workspace (Dec 9 2026), after Peter's Italy With Bella prototype: three views of the
 * signed-in designer's real trips — Daily Focus, Journey, Portfolio — with search, a stage
 * filter, sorting and a trip overview dialog. Display only; "Open trip" goes to the existing
 * Build tab. Next actions come from lib/workspace/priority.ts (tested); nothing is written.
 */

type View = 'focus' | 'journey' | 'portfolio'
type Sort = 'priority' | 'departure' | 'name' | 'stage'
const VIEWS: View[] = ['focus', 'journey', 'portfolio']
const VIEW_KEY = 'bella-view'
const GROUPS: WorkGroup[] = ['attention', 'soon', 'ready']
const IMAGE_SRC: Record<Exclude<WorkspaceImage, null>, string> = {
  rome: '/workspace/rome.jpg',
  coast: '/workspace/coast.jpg',
  tuscany: '/workspace/tuscany.jpg',
  venice: '/workspace/venice.jpg',
}

export function Workspace({
  trips,
  fallback,
  scope = 'mine',
  userId = '',
  canCreate = false,
  openTab,
}: {
  trips: WorkspaceTrip[]
  fallback: boolean
  /** My trips (default) or every open team trip (?scope=all). */
  scope?: 'mine' | 'all'
  userId?: string
  /** Builders can start a trip from scratch (New trip). */
  canCreate?: boolean
  /** Builders open a trip on Build, the booking team on Bookings (as the Trips list did). */
  openTab: 'build' | 'bookings'
}) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.workspace
  const router = useRouter()
  const [view, setView] = useState<View>('focus')
  const [query, setQuery] = useState('')
  const [stage, setStage] = useState('') // '' | '0'..'6' | 'deferred'
  const [owner, setOwner] = useState('')
  const [departFrom, setDepartFrom] = useState('')
  const [departTo, setDepartTo] = useState('')
  // Owners on screen, for the owner filter (All trips only); the signed-in user first.
  const owners = useMemo(() => {
    const byId = new Map<string, string>()
    for (const trip of trips) if (trip.ownerId) byId.set(trip.ownerId, trip.ownerName ?? trip.ownerId)
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => (a.id === userId ? -1 : b.id === userId ? 1 : a.name.localeCompare(b.name)))
  }, [trips, userId])
  const [sort, setSort] = useState<Sort>('priority')
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY) as View | null
      if (saved && VIEWS.includes(saved)) setView(saved)
    } catch {
      // private mode: default view
    }
  }, [])
  function chooseView(next: View) {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // ignore
    }
  }
  function clearFilters() {
    setQuery('')
    setStage('')
    setOwner('')
    setDepartFrom('')
    setDepartTo('')
    setSort('priority')
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return trips
      .filter((trip) => (stage === 'deferred' ? trip.deferred : !trip.deferred))
      .filter((trip) => stage === '' || stage === 'deferred' || trip.stage === Number(stage))
      .filter((trip) => !owner || trip.ownerId === owner)
      .filter((trip) => !departFrom || (trip.departureDate !== null && trip.departureDate >= departFrom))
      .filter((trip) => !departTo || (trip.departureDate !== null && trip.departureDate <= departTo))
      .filter((trip) => !q || [trip.name, trip.ownerName ?? '', ...trip.destinations, ...contextText(trip, all)].join(' ').toLowerCase().includes(q))
      .sort((a, b) => {
        switch (sort) {
          case 'departure':
            return (a.departureDate ?? '9999').localeCompare(b.departureDate ?? '9999')
          case 'name':
            return a.name.localeCompare(b.name)
          case 'stage':
            return a.stage - b.stage
          default:
            return a.priority.rank - b.priority.rank
        }
      })
  }, [trips, query, stage, sort, owner, departFrom, departTo])
  const total = trips.filter((trip) => !trip.deferred).length
  const open = trips.find((trip) => trip.id === openId) ?? null
  const [title, subtitle] = t.titles[view]

  return (
    <div className="min-h-screen bg-iwb-cream text-[14px] text-iwb-charcoal">
      <main className="mx-auto max-w-[1600px] px-[4%] pb-12 pt-8 max-[800px]:px-4 max-[800px]:pt-6">
        <div className="mb-6 flex items-end justify-between gap-6 max-[1100px]:flex-col max-[1100px]:items-start">
          <div>
            <Eyebrow>{t.eyebrow}</Eyebrow>
            <h1 className="my-2 font-display text-[36px] font-medium leading-tight text-iwb-green">{title}</h1>
            <p className="mt-2 leading-relaxed">{subtitle}</p>
            {fallback && <p className="mt-1 text-xs text-[#6c6860]">{t.recentHint}</p>}
          </div>
          <div>
            <Eyebrow className="mb-2">{t.viewLabel}</Eyebrow>
            <div role="group" aria-label={t.viewLabel} className="flex whitespace-nowrap rounded-[5px] border border-[#cdbda9] p-[3px]">
              {VIEWS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() => chooseView(value)}
                  className={`rounded-[3px] px-[15px] py-2.5 font-button font-bold text-sm focus-ring max-[800px]:px-2 ${
                    view === value ? 'bg-iwb-green text-iwb-cream' : ''
                  }`}
                >
                  {t.views[value]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div role="group" aria-label={t.scopeLabel} className="mb-3 flex items-center gap-2">
          {(['mine', 'all'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={scope === value}
              onClick={() => router.push(value === 'all' ? '/?scope=all' : '/')}
              className={`rounded-full border px-4 py-1.5 font-button font-bold text-sm focus-ring ${
                scope === value ? 'border-iwb-green bg-iwb-green text-iwb-cream' : 'border-[#cdbda9] hover:border-iwb-green'
              }`}
            >
              {t.scopes[value]}
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              onClick={() => router.push('/trips/new')}
              className="ml-auto rounded-full bg-iwb-green px-4 py-1.5 font-button font-bold text-sm text-iwb-cream hover:opacity-90 focus-ring"
            >
              {all.newTrip.button}
            </button>
          )}
        </div>
        <div className="mb-6 flex flex-wrap items-center gap-2.5 border-y border-[#d8c9b8] py-[13px]">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchLabel}
            className="min-h-10 w-[290px] rounded border border-[#d5c6b5] bg-iwb-paper px-3 py-2.5 focus-ring max-[800px]:w-full"
          />
          <select
            value={stage}
            onChange={(event) => setStage(event.target.value)}
            aria-label={t.stageLabel}
            className="min-h-10 rounded border border-[#d5c6b5] bg-iwb-paper px-3 py-2.5 focus-ring"
          >
            <option value="">{t.allStages}</option>
            {t.stages.map((name, index) => (
              <option key={index} value={index}>
                {name}
              </option>
            ))}
            <option value="deferred">{t.deferred}</option>
          </select>
          {scope === 'all' && owners.length > 1 && (
            <select
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              aria-label={t.ownerLabel}
              className="min-h-10 rounded border border-[#d5c6b5] bg-iwb-paper px-3 py-2.5 focus-ring"
            >
              <option value="">{t.allOwners}</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id === userId ? `${o.name} (${t.me})` : o.name}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-1.5 text-xs">
            {t.departsFrom}
            <input
              type="date"
              value={departFrom}
              onChange={(event) => setDepartFrom(event.target.value)}
              className="min-h-10 rounded border border-[#d5c6b5] bg-iwb-paper px-2 py-2 focus-ring"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs">
            {t.departsTo}
            <input
              type="date"
              value={departTo}
              onChange={(event) => setDepartTo(event.target.value)}
              className="min-h-10 rounded border border-[#d5c6b5] bg-iwb-paper px-2 py-2 focus-ring"
            />
          </label>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
            aria-label={t.sortLabel}
            className="min-h-10 rounded border border-[#d5c6b5] bg-iwb-paper px-3 py-2.5 focus-ring"
          >
            {(Object.keys(t.sorts) as Sort[]).map((key) => (
              <option key={key} value={key}>
                {t.sorts[key]}
              </option>
            ))}
          </select>
          <button type="button" onClick={clearFilters} className="py-2 font-button font-bold text-sm text-iwb-green hover:underline focus-ring">
            {t.clear}
          </button>
          <span aria-live="polite" className="ml-auto text-xs">
            {t.count(visible.length, total)}
          </span>
        </div>

        {visible.length === 0 ? (
          <section className="rounded-md border border-iwb-line bg-iwb-paper p-12 text-center">
            <h2 className="font-display text-xl font-medium text-iwb-green">{t.empty}</h2>
            <p className="my-3">{t.emptyHint}</p>
            <PrimaryButton onClick={clearFilters}>{t.clear}</PrimaryButton>
          </section>
        ) : view === 'focus' ? (
          <FocusView trips={visible} fallback={fallback} onOpen={setOpenId} />
        ) : view === 'journey' ? (
          <JourneyView trips={visible} openTab={openTab} />
        ) : (
          <PortfolioView trips={visible} allTrips={trips} onOpen={setOpenId} onDestination={setQuery} />
        )}
      </main>

      <TripDialog trip={open} onClose={() => setOpenId(null)} onOpenTrip={(id) => router.push(`/trips/${id}/${openTab}`)} />
    </div>
  )
}

// ---------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------

function Eyebrow({ children, className = '', light = false }: { children: React.ReactNode; className?: string; light?: boolean }) {
  return (
    <div className={`text-[10px] font-bold uppercase tracking-[2.6px] ${light ? 'text-white' : 'text-iwb-green'} ${className}`}>
      {children}
    </div>
  )
}

function PrimaryButton({ children, onClick, label, full = false }: { children: React.ReactNode; onClick: () => void; label?: string; full?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`rounded border border-iwb-green bg-iwb-green px-[15px] py-2.5 font-button font-bold text-sm text-iwb-cream focus-ring ${full ? 'mt-3 w-full' : ''}`}
    >
      {children}
    </button>
  )
}

function formatDeparture(date: string | null, all: Strings, locale: Locale): string {
  if (!date) return all.workspace.notConfirmed
  return new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function formatDay(date: string, locale: Locale): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function contextText(trip: WorkspaceTrip, all: Strings): string[] {
  const t = all.workspace
  return trip.context.map((item) => (item.startsWith('pax:') ? t.party(Number(item.slice(4))) : item))
}

function destinationsText(trip: WorkspaceTrip, all: Strings): string {
  return trip.destinations.length > 0 ? trip.destinations.join(', ') : all.workspace.noDestinations
}

/** The suggested next action and its reason, in words, from the tested priority rules. */
export function describeAction(action: NextAction, all: Strings, locale: Locale): { title: string; reason: string } {
  const a = all.workspace.actions
  switch (action.key) {
    case 'alert':
      return { title: action.message, reason: a.alertReason(action.count) }
    case 'followUpItinerary':
      return { title: a.followUpItinerary, reason: a.followUpReason('itinerary', action.days, formatDay(action.since, locale)) }
    case 'followUpPricing':
      return { title: a.followUpPricing, reason: a.followUpReason('pricing', action.days, formatDay(action.since, locale)) }
    case 'departureReadiness':
      return { title: a.departureReadiness, reason: a.departsIn(action.days, formatDay(action.date, locale)) }
    case 'presentation':
      return { title: a.presentation, reason: a.presentationReason }
    case 'stageDefault':
      return {
        title: a.byStage[action.stage] ?? a.byStage[1],
        reason: !action.departure
          ? a.noDeparture
          : action.days !== null && action.days < 0
            ? a.departed(formatDay(action.departure.slice(0, 10), locale))
            : a.departs(formatDay(action.departure.slice(0, 10), locale)),
      }
  }
}

function Progress({ trip, dots = false }: { trip: WorkspaceTrip; dots?: boolean }) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.workspace
  const signed = trip.stage === 6
  return (
    <div
      role="img"
      aria-label={t.stageOf(trip.stage + 1, t.stages[trip.stage])}
      className={dots ? 'relative my-2 flex items-center justify-between' : 'my-2 flex items-center gap-1'}
    >
      {dots && <span aria-hidden className="absolute left-2 right-2 top-2 h-0.5 bg-[#ded1c1]" />}
      {t.stages.map((name, index) => {
        const done = index < trip.stage || signed
        const current = !signed && index === trip.stage
        if (!dots) {
          return (
            <span
              key={index}
              title={name}
              className={`h-[5px] flex-1 rounded ${done ? 'bg-iwb-green' : current ? 'bg-iwb-apricot' : 'bg-iwb-sand'}`}
            />
          )
        }
        return (
          <span
            key={index}
            title={name}
            className={`relative grid h-[18px] w-[18px] place-items-center rounded-full border-2 text-[10px] ${
              done
                ? 'border-iwb-green bg-iwb-green text-white'
                : current
                  ? 'border-[#a47746] bg-iwb-apricot text-iwb-green'
                  : 'border-[#cbbba8] bg-iwb-paper'
            }`}
          >
            {done ? '✓' : current ? '•' : ''}
          </span>
        )
      })}
    </div>
  )
}

function Photo({ image, className, children }: { image: WorkspaceImage; className: string; children?: React.ReactNode }) {
  if (!image) {
    return (
      <div className={`${className} grid place-items-center bg-iwb-green font-display text-4xl text-iwb-apricot`} aria-hidden={!children}>
        ❧{children}
      </div>
    )
  }
  return (
    <div className={`${className} bg-cover bg-center`} style={{ backgroundImage: `url('${IMAGE_SRC[image]}')` }}>
      {children}
    </div>
  )
}

function StageLabel({ trip, className = '' }: { trip: WorkspaceTrip; className?: string }) {
  const all = useStrings()
  const t = all.workspace
  // A coloured pill rather than plain text (Peter, Dec 14 2026): apricot while in progress, solid
  // green once the contract is signed, grey when deferred.
  const tone = trip.deferred
    ? 'bg-iwb-sand text-iwb-charcoal/80'
    : trip.stage === 6
      ? 'bg-iwb-green text-white'
      : 'bg-[#F6E3CC] text-iwb-green'
  return (
    <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold tracking-[0.15px] ${tone} ${className}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${trip.deferred ? 'bg-iwb-charcoal/50' : trip.stage === 6 ? 'bg-white' : 'bg-iwb-apricot'}`} />
      {trip.deferred ? t.deferred : t.stages[trip.stage]}
      {!trip.deferred && <span className="font-normal opacity-70">{trip.stage + 1}/7</span>}
    </span>
  )
}

// ---------------------------------------------------------------------------------------
// Daily Focus
// ---------------------------------------------------------------------------------------

function FocusView({ trips, fallback, onOpen }: { trips: WorkspaceTrip[]; fallback: boolean; onOpen: (id: string) => void }) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.workspace
  // Dec 11 2026 (Peter): only "Needs attention" starts open; the other groups are collapsed
  // with a count. When nothing needs attention, the first group that has trips opens instead.
  const [openGroups, setOpenGroups] = useState<Set<WorkGroup>>(() => {
    const first = GROUPS.find((g) => trips.some((trip) => trip.priority.group === g))
    return new Set<WorkGroup>(first ? [first] : ['attention'])
  })
  function toggle(group: WorkGroup) {
    setOpenGroups((prev) => {
      const next = new Set(prev)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })
  }
  let n = 0
  return (
    <div className="grid grid-cols-[1.55fr_1fr] items-start gap-6 max-[800px]:grid-cols-1">
      <section className="overflow-hidden rounded-md border border-iwb-line bg-iwb-paper">
        <div className="relative flex h-[142px] items-end bg-cover bg-center p-5 text-white" style={{ backgroundImage: "url('/workspace/coast.jpg')" }}>
          <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#103432e8] to-transparent" />
          <div className="relative">
            <Eyebrow light>{t.heroEyebrow}</Eyebrow>
            <h2 className="font-display text-xl font-medium text-white">{t.heroTitle}</h2>
          </div>
        </div>
        {GROUPS.map((group) => {
          const items = trips.filter((trip) => trip.priority.group === group)
          const start = n
          n += items.length
          if (items.length === 0) return null
          const isOpen = openGroups.has(group)
          return (
            <div key={group}>
              <button
                type="button"
                onClick={() => toggle(group)}
                aria-expanded={isOpen}
                aria-controls={`focus-group-${group}`}
                className="flex w-full items-center gap-2 bg-iwb-band px-[22px] py-3 text-left text-[10px] font-bold uppercase tracking-[1.6px] text-iwb-green hover:bg-[#e8dccb] focus-ring"
              >
                <span aria-hidden className={`inline-block w-3 text-[11px] transition-transform ${isOpen ? 'rotate-90' : ''}`}>›</span>
                <span>{t.groups[group]}</span>
                <span className="rounded-full bg-iwb-paper px-2 py-[1px] text-[11px] tracking-normal">{items.length}</span>
              </button>
              {isOpen && <div id={`focus-group-${group}`}>
              {items.map((trip, i) => {
                const index = start + i
                const { title, reason } = describeAction(trip.priority.action, all, locale)
                return (
                  <div key={trip.id} className="grid grid-cols-[40px_1fr_auto] items-center gap-3 border-b border-iwb-sand px-[22px] py-[17px] last:border-b-0">
                    <div className={`grid h-[31px] w-[31px] place-items-center rounded-full font-button text-[15px] text-iwb-green ${index === 0 ? 'bg-iwb-apricot' : 'bg-iwb-sand'}`}>
                      {index + 1}
                    </div>
                    <div className="min-w-0">
                      <strong className="text-[15px] font-bold text-iwb-green">{trip.name}</strong> <TravelerFlagRow flags={trip.travelerFlags} className="align-middle" />
                      <div className="text-xs leading-normal text-[#6c6860]">
                        {trip.deferred ? t.deferred : t.stages[trip.stage]} · {formatDeparture(trip.departureDate, all, locale)}
                      </div>
                      <p className="mt-1.5 text-[13px] leading-normal">{title}</p>
                      <div className="text-xs text-[#6c6860]">{reason}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpen(trip.id)}
                      aria-label={t.openNamed(trip.name)}
                      className="py-2 text-left font-button font-bold text-sm text-iwb-green hover:underline focus-ring"
                    >
                      {t.open}
                    </button>
                  </div>
                )
              })}
              </div>}
            </div>
          )
        })}
      </section>

      <aside className="overflow-hidden rounded-md border border-iwb-line bg-iwb-paper">
        <div className="flex items-center justify-between border-b border-iwb-sand px-[22px] py-[19px]">
          <h2 className="font-display text-xl font-medium text-iwb-green">{fallback ? t.recentTrips : t.myTrips}</h2>
          <span className="text-xs text-[#6c6860]">{t.journeys(trips.length)}</span>
        </div>
        {trips.map((trip) => (
          <button
            key={trip.id}
            type="button"
            onClick={() => onOpen(trip.id)}
            className="grid w-full grid-cols-[1fr_auto] gap-2 border-b border-iwb-sand px-5 py-3 text-left last:border-b-0 hover:bg-[#f4e8d9] focus-ring"
          >
            <div className="min-w-0">
              <span className="flex min-w-0 items-center gap-2"><span className="truncate text-[15px] font-bold text-iwb-green">{trip.name}</span><TravelerFlagRow flags={trip.travelerFlags} /></span>
              <StageLabel trip={trip} className="mt-1" />
              <Progress trip={trip} />
            </div>
            <div className="self-center text-right text-xs text-[#6c6860]">{formatDeparture(trip.departureDate, all, locale)} &nbsp;›</div>
          </button>
        ))}
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------------------
// Journey
// ---------------------------------------------------------------------------------------

const JOURNEY_COLUMNS =
  'grid grid-cols-[1.2fr_.65fr_1.55fr_1.1fr] items-center gap-[17px] max-[1100px]:grid-cols-[1.2fr_.65fr_1.3fr_1fr] max-[1100px]:gap-2.5 max-[800px]:grid-cols-2'

/**
 * Each Journey row opens its trip (Dec 12, Peter): the trip name is a real link stretched over
 * the whole row with ::after, so a click anywhere on the row, middle-click, Ctrl/Cmd-click and
 * keyboard focus all work, and screen readers hear one link named after the trip. The traveller
 * flags sit above the overlay (z-10 over z-1, which also covers the relatively positioned
 * progress dots) so their tooltips still show on hover.
 */
function JourneyView({ trips, openTab }: { trips: WorkspaceTrip[]; openTab: 'build' | 'bookings' }) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.workspace
  return (
    <section className="overflow-hidden rounded-md border border-iwb-line bg-iwb-paper">
      <div className="flex flex-wrap gap-3 border-b border-iwb-sand px-[19px] py-[13px] text-[11px] text-iwb-green">
        {t.stages.map((name, index) => (
          <span key={index}>
            {index + 1}. {name}
          </span>
        ))}
      </div>
      <div className={`${JOURNEY_COLUMNS} border-b border-iwb-sand bg-iwb-sand px-[19px] py-[17px] text-[10px] font-bold uppercase tracking-[1px] text-iwb-green max-[800px]:hidden`}>
        <span>{t.columns.client}</span>
        <span>{t.columns.departure}</span>
        <span>{t.columns.progress}</span>
        <span>{t.columns.action}</span>
      </div>
      {trips.map((trip) => {
        const { title, reason } = describeAction(trip.priority.action, all, locale)
        return (
          <div key={trip.id} className={`${JOURNEY_COLUMNS} relative border-b border-iwb-sand px-[19px] py-[17px] last:border-b-0 hover:bg-[#f4e8d9]`}>
            <div className="flex items-center gap-[11px] max-[800px]:col-span-2">
              <Photo image={trip.image} className="h-[49px] w-[54px] shrink-0 overflow-hidden rounded max-[1100px]:hidden" />
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[15px] font-bold text-iwb-green">
                  <Link
                    href={`/trips/${trip.id}/${openTab}`}
                    className="after:absolute after:inset-0 after:z-[1] after:content-[''] hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-iwb-apricot"
                  >
                    {trip.name}
                  </Link>
                  <TravelerFlagRow flags={trip.travelerFlags} className="relative z-10" />
                </div>
                <div className="text-xs text-[#6c6860]">{destinationsText(trip, all)}</div>
              </div>
            </div>
            <div>{formatDeparture(trip.departureDate, all, locale)}</div>
            <div>
              <StageLabel trip={trip} />
              <Progress trip={trip} dots />
            </div>
            <div>
              <strong className="text-iwb-green">{title}</strong>
              <div className="text-xs text-[#6c6860]">{reason}</div>
            </div>
          </div>
        )
      })}
    </section>
  )
}

// ---------------------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------------------

function PortfolioView({
  trips,
  allTrips,
  onOpen,
  onDestination,
}: {
  trips: WorkspaceTrip[]
  allTrips: WorkspaceTrip[]
  onOpen: (id: string) => void
  onDestination: (destination: string) => void
}) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.workspace
  const destinations = [...new Set(allTrips.flatMap((trip) => trip.destinations))].sort((a, b) => a.localeCompare(b))
  return (
    <div className="grid grid-cols-[1fr_300px] items-start gap-6 max-[1100px]:grid-cols-[1fr_240px] max-[800px]:grid-cols-1">
      <section className="grid grid-cols-3 gap-[15px] max-[1100px]:grid-cols-2 max-[800px]:grid-cols-1">
        {trips.map((trip) => {
          const { title, reason } = describeAction(trip.priority.action, all, locale)
          return (
            <article
              key={trip.id}
              className="flex min-w-0 flex-col overflow-hidden rounded-md border border-iwb-line bg-iwb-paper transition hover:-translate-y-0.5 hover:border-[#b79c7c] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              <Photo image={trip.image} className="relative h-[117px]">
                <StageLabel trip={trip} className="absolute bottom-2.5 left-2.5 shadow-sm" />
              </Photo>
              <div className="flex flex-1 flex-col p-4">
                <h3 className="flex items-center gap-2 font-serif text-lg font-bold text-iwb-green">{trip.name}<TravelerFlagRow flags={trip.travelerFlags} /></h3>
                <p className="my-1.5 text-xs leading-snug text-[#6c6860]">{destinationsText(trip, all)}</p>
                <p className="my-1.5 leading-snug">{[formatDeparture(trip.departureDate, all, locale), ...contextText(trip, all)].join(' · ')}</p>
                <Progress trip={trip} />
                <div className="mt-2.5 flex-1 border-t border-iwb-sand pt-2.5">
                  <Eyebrow>{t.nextStep}</Eyebrow>
                  <p className="my-1.5">
                    <strong className="text-iwb-green">{title}</strong>
                  </p>
                  <div className="text-xs text-[#6c6860]">{reason}</div>
                </div>
                <PrimaryButton onClick={() => onOpen(trip.id)} label={t.openNamed(trip.name)} full>
                  {t.openTrip}
                </PrimaryButton>
              </div>
            </article>
          )
        })}
      </section>
      <aside className="sticky top-5 overflow-hidden rounded-md border border-iwb-line bg-iwb-paper p-[17px] max-[800px]:static">
        <Eyebrow>{t.mapEyebrow}</Eyebrow>
        <h2 className="mt-1.5 font-display text-xl font-medium text-iwb-green">{t.mapTitle}</h2>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/workspace/map.jpg" alt={t.mapAlt} className="my-3 block w-full rounded" />
        <p className="text-xs text-[#6c6860]">{t.mapHint}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {destinations.map((destination) => (
            <button
              key={destination}
              type="button"
              onClick={() => onDestination(destination)}
              className="rounded border border-iwb-sand bg-iwb-cream px-[9px] py-[5px] text-xs focus-ring"
            >
              {destination}
            </button>
          ))}
        </div>
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------------------
// Trip overview dialog
// ---------------------------------------------------------------------------------------

function TripDialog({ trip, onClose, onOpenTrip }: { trip: WorkspaceTrip | null; onClose: () => void; onOpenTrip: (id: string) => void }) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.workspace
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (trip && !dialog.open) dialog.showModal()
    if (!trip && dialog.open) dialog.close()
  }, [trip])

  const action = trip ? describeAction(trip.priority.action, all, locale) : null
  return (
    <dialog
      ref={ref}
      aria-labelledby="trip-overview-title"
      onClose={onClose}
      onClick={(event) => event.target === ref.current && onClose()}
      className="w-[min(540px,92vw)] rounded-lg border border-iwb-sand bg-iwb-paper p-0 text-iwb-charcoal shadow-[0_20px_80px_#10343245] backdrop:bg-[#10343288]"
    >
      {trip && action && (
        <div className="p-[25px]">
          <button type="button" onClick={onClose} aria-label={t.close} className="float-right text-[26px] leading-none text-iwb-green focus-ring">
            ×
          </button>
          <Eyebrow>{t.dialogEyebrow}</Eyebrow>
          <h2 id="trip-overview-title" className="mt-2.5 font-display text-xl font-medium text-iwb-green">
            {trip.name}
          </h2>
          <p className="my-3 leading-relaxed">
            {destinationsText(trip, all)}
            <br />
            {[formatDeparture(trip.departureDate, all, locale), ...contextText(trip, all)].join(' · ')}
          </p>
          <StageLabel trip={trip} />
          <Progress trip={trip} />
          <div className="my-[18px] rounded bg-iwb-sand p-[15px]">
            <Eyebrow>{t.suggested}</Eyebrow>
            <p className="mt-1.5 leading-relaxed">
              <strong>{action.title}</strong>
              <br />
              {action.reason}
            </p>
          </div>
          <h3 className="font-display text-[17px] font-medium text-iwb-green">{t.journeyStages}</h3>
          <ol className="list-decimal pl-6 leading-[1.9]">
            {t.stages.map((name, index) => (
              <li key={index} className={index === trip.stage ? 'bg-iwb-sand font-bold text-iwb-green' : ''}>
                {name}
                {index < trip.stage || trip.stage === 6 ? ' ✓' : index === trip.stage ? ` — ${t.current}` : ''}
              </li>
            ))}
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton onClick={() => onOpenTrip(trip.id)}>{t.openTrip}</PrimaryButton>
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-iwb-green px-[15px] py-2.5 font-button font-bold text-sm text-iwb-green focus-ring"
            >
              {t.back}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
