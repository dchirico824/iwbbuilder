'use client'

import { useEffect, useMemo, useState } from 'react'

import type { BookingDetail, BookingSummary, DrawerTraveller } from '@/lib/salesforce/booking-types'
import type { BookerOption } from '@/lib/team-load'
import { groupByBucket } from '@/lib/work-buckets'
import { STATUS_CLASS, statusColour } from '@/lib/status-colour'
import { WORK_FILTERS, pauseTone, componentIcon, ownerOptions, isTbdSupplier, matchesFilter, stageNumber, workStats, type WorkFilter } from '@/lib/my-work'
import { combineWork, combinedStats, groupMatches, taskMatches, type LineGroup } from '@/lib/combined-work'
import { byTrip, type TripHead } from '@/lib/by-trip'
import { lineMatches, searchWords, searchWork } from '@/lib/task-search'
import type { AppTask } from '@/lib/tasks'
import { AddTaskButton, TaskItem, type RelatedChoice } from '@/components/tasks'
import { BookingStageBadge } from '@/components/stage-badge'
import { bucketFor } from '@/lib/work-buckets'
import { flagsForLine, type RaisedTravelerFlag } from '@/lib/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'
import { ComponentIconTile } from '@/components/component-icon'
import { useStrings } from '@/lib/i18n/client'
import { BookingDrawer } from '@/components/booking-drawer'
import { useWorking } from '@/components/working'
import { loadBookingDetail } from './actions'
import { taskDate } from '@/lib/task-date'

/**
 * The queue, after the task app prototype: filter chips, stat cards, rows grouped by when
 * they are due, and the booking drawer beside the list. Bucketing and counting happen here
 * rather than on the server so they use the viewer's "now" (lib/my-work.ts, tested).
 */
export function WorkList({
  bookings,
  details,
  amberDays,
  flagsByTrip,
  travellersByTrip = {},
  reassignOptions,
  overview = false,
  showOwner = false,
  initialOwner = '',
  userId,
  tasks,
  contextLines = [],
  tripHeads = {},
}: {
  bookings: BookingSummary[]
  /**
   * My tasks as one list (Dec 11 2026): open Tasks, nested under their booking line or in
   * "Other tasks". Left out (the Research list), the list is lines only.
   */
  tasks?: AppTask[]
  /** Lines a task is on that are not in the queue, shown dimmed. */
  contextLines?: BookingSummary[]
  /** Client, trip and dates for the "By trip" view. */
  tripHeads?: Record<string, TripHead>
  details: Record<string, BookingDetail>
  /** From IWB_Setting__mdt.Status_Amber_Days — editable by IWB, not hardcoded. */
  amberDays: number
  /** Traveller flags per trip, since the queue spans trips. */
  flagsByTrip: Record<string, RaisedTravelerFlag[]>
  /** Travellers per trip, for the drawer's trip context. */
  travellersByTrip?: Record<string, DrawerTraveller[]>
  /** For roles that can reassign: who lines can go to. */
  reassignOptions?: BookerOption[]
  /** Show the filters and stat cards (the main queue, not the research list under it). */
  overview?: boolean
  /** All tasks: show who each line is assigned to, and an owner filter. */
  showOwner?: boolean
  /** All tasks: owner (User Id) to start filtered to, from `?owner=`. */
  initialOwner?: string
  /** The signed-in user, marked "(me)" in the owner filter. */
  userId?: string
}) {
  const t = useStrings()
  const w = t.work
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<WorkFilter>('all')
  const [trip, setTrip] = useState<string>('')
  const [query, setQuery] = useState('')
  const [owner, setOwner] = useState<string>(initialOwner)
  const [loaded, setLoaded] = useState<Record<string, BookingDetail>>({})
  /**
   * Tasks under a line are folded by default (Peter, Dec 11 2026), with a "▸ 2 tasks" marker that
   * turns red when one is overdue. Open lines are remembered while on the page.
   */
  const [openLines, setOpenLines] = useState<Set<string>>(new Set())
  const [allOpen, setAllOpen] = useState(false)
  const isOpen = (id: string) => allOpen !== openLines.has(id)
  const toggleTasks = (id: string) =>
    setOpenLines((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const setAll = (open: boolean) => {
    setAllOpen(open)
    setOpenLines(new Set())
  }
  const overdueCount = (list: readonly { dueDate: string | null }[]) => list.filter((task) => bucketFor(task.dueDate, new Date()) === 'overdue').length
  /** By due date (buckets) or By trip (client projects with categories); remembered per browser. */
  // By trip is the default (team notes, Dec 15 2026: the client and category blocks were missed
  // because the page opened By due date); a choice of By due date is remembered.
  const [view, setViewState] = useState<'due' | 'trip'>('trip')
  useEffect(() => {
    if (window.localStorage.getItem('iwb.tasksView') === 'due') setViewState('due')
  }, [])
  const setView = (next: 'due' | 'trip') => {
    setViewState(next)
    window.localStorage.setItem('iwb.tasksView', next)
  }
  const working = useWorking()
  const now = new Date()
  // Owners on screen, for the owner filter (All tasks only); the signed-in user first.
  const withTasks = tasks !== undefined
  const owners = useMemo(
    () => ownerOptions([...bookings, ...(tasks ?? []).map((task) => ({ assigneeId: task.ownerId, assigneeName: task.ownerName }))], userId),
    [bookings, tasks, userId],
  )
  const byOwner = useMemo(
    () => (showOwner && owner ? bookings.filter((booking) => booking.assigneeId === owner) : bookings),
    [bookings, owner, showOwner],
  )
  const tasksByOwner = useMemo(
    () => (showOwner && owner ? (tasks ?? []).filter((task) => task.ownerId === owner) : (tasks ?? [])),
    [tasks, owner, showOwner],
  )
  // Trips in this queue, for the trip filter (Derek: builders need to see one trip's tasks).
  const trips = useMemo(() => {
    const byId = new Map<string, string>()
    for (const b of [...byOwner, ...contextLines]) if (b.tripId) byId.set(b.tripId, b.tripName ?? b.tripId)
    for (const task of tasksByOwner) if (task.tripId) byId.set(task.tripId, task.tripName ?? task.tripId)
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [byOwner, tasksByOwner, contextLines])
  // "+ Add task" can be for a trip in this list (team notes, Dec 12 2026: the button had no trip
  // option). With a trip filtered, that trip comes first, so it is the default.
  const tripChoices: RelatedChoice[] = trips.map((option) => ({ id: option.id, label: t.tasks.relatedTrip(option.name) }))
  const none: RelatedChoice = { id: null, label: t.tasks.relatedNone }
  const addTaskChoices: RelatedChoice[] = trip
    ? [...tripChoices.filter((c) => c.id === trip), none, ...tripChoices.filter((c) => c.id !== trip)]
    : [none, ...tripChoices]
  const inTrip = trip ? byOwner.filter((booking) => booking.tripId === trip) : byOwner
  const words = searchWords(query)
  const visible = inTrip.filter((booking) => matchesFilter(booking, filter, now) && lineMatches(booking, words, { heads: tripHeads, categoryLabels: w.categories as Record<string, string> }))
  // One list: lines with their tasks nested, bucketed by the earliest due of the line and its tasks.
  const allWork = combineWork(inTrip, trip ? tasksByOwner.filter((task) => task.tripId === trip) : tasksByOwner, trip ? contextLines.filter((l) => l.tripId === trip) : contextLines)
  // The search box narrows what's listed (stats keep counting the whole queue).
  const searchCtx = { heads: tripHeads, categoryLabels: w.categories as Record<string, string> }
  const searched = searchWork(allWork, query, searchCtx)
  const work = allWork
  const lineGroups = searched.groups.filter((group) => groupMatches(group, filter, now))
  const otherTasks = searched.other.filter((task) => taskMatches(task, filter, now))
  const groups = withTasks
    ? groupByBucket(lineGroups).map(({ bucket, items }) => ({ bucket, items: items.map((g) => g.line), nested: items }))
    : groupByBucket(visible).map(({ bucket, items }) => ({ bucket, items, nested: null }))
  const stats = withTasks ? combinedStats(work, now) : workStats(inTrip, now)
  const nestedFor = (nested: typeof lineGroups | null, id: string) => nested?.find((g) => g.line.id === id)
  // By trip: the same filtered lines and tasks, regrouped by client trip and category.
  const tripView = byTrip({ groups: lineGroups, other: otherTasks }, tripHeads)
  const detailFor = (id: string) => details[id] ?? loaded[id]

  const open = (id: string) => {
    setOpenId(id)
    if (detailFor(id)) return
    // Not preloaded (long queue): fetch this one drawer on demand.
    void working.run(w.loading, async () => {
      const detail = await loadBookingDetail(id)
      if (detail) setLoaded((all) => ({ ...all, [id]: detail }))
      else working.toast(w.loadFailed, 'error')
    })
  }
  const openDetail = openId ? detailFor(openId) : undefined
  // "?line=<id>" opens that line's drawer: the link in a booking conversation's Slack ping.
  useEffect(() => {
    const line = new URLSearchParams(window.location.search).get('line')
    if (line && /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(line)) open(line)
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** One booking line row with its nested tasks (both views). `group` is null for the Research list. */
  const lineItem = (booking: BookingSummary, group: LineGroup | null | undefined, hideTrip = false) => {
    const step = stageNumber(booking.stage)
    const selected = booking.id === openId
    return (
                  <li key={booking.id} className="border-t border-iwb-sand first:border-t-0">
                    <button
                      type="button"
                      onClick={() => open(booking.id)}
                      className={`flex min-h-[60px] w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-iwb-canvas ${
                        selected ? 'bg-iwb-canvas shadow-[inset_3px_0_0_#103432]' : ''
                      } ${group?.context ? 'opacity-60' : ''}`}
                    >
                      <span
                        title={booking.stage ?? ''}
                        className={`w-9 shrink-0 rounded-md py-1 text-center font-bold ${
                          step === 7
                            ? 'bg-iwb-green text-[11px] text-white'
                            : step
                            ? 'bg-iwb-sand text-[11px] text-iwb-green'
                            : pauseTone(booking.stage) === 'modify'
                              ? 'bg-purple-100 text-sm text-purple-800'
                              : 'bg-amber-100 text-sm text-amber-900'
                        }`}
                      >
                        {step === 7 ? '✓' : (step ?? '⏸')}
                      </span>
                      <ComponentIconTile kind={componentIcon(booking.componentType)} label={booking.componentType} />
                      <span className="min-w-0 flex-1">
                        {!hideTrip && booking.tripId && tripHeads[booking.tripId]?.clientName && (
                          <span className="block truncate text-[11px] font-semibold uppercase tracking-wider text-iwb-apricot">
                            {tripHeads[booking.tripId].clientName}
                          </span>
                        )}
                        <span className="block truncate text-[15px] font-bold text-iwb-green">{booking.taskTitle ?? booking.name}</span>
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-iwb-charcoal/70">
                          <BookingStageBadge stage={booking.stage} from={booking.pausedFrom} fromText={w.fromStage} />
                          {booking.assigneeName && (
                            <span className={showOwner ? 'font-semibold text-iwb-green' : ''}>· {t.tasks.forWhom(booking.assigneeName)}</span>
                          )}
                          {booking.tripName && !hideTrip && <span>· {booking.tripName}</span>}
                          {booking.serviceDate && <span>· {w.serviceOn(booking.serviceDate)}</span>}
                          {booking.needsResearch && (
                            <span className="rounded-full bg-amber-100 px-2 font-semibold text-amber-800">{w.research}</span>
                          )}
                          {isTbdSupplier(booking.supplierName) && (
                            <span className="rounded-full bg-red-50 px-2 font-semibold text-red-700">TBD</span>
                          )}
                          <TravelerFlagRow flags={booking.tripId ? flagsForLine(flagsByTrip[booking.tripId] ?? [], booking.componentType) : []} />
                        </span>
                      </span>
                      {booking.dueDate ? (
                        <span
                          className={`shrink-0 whitespace-nowrap text-xs font-semibold ${STATUS_CLASS[statusColour(booking.dueDate, amberDays)]}`}
                        >
                          {taskDate(booking.dueDate)}
                        </span>
                      ) : (
                        <span className="shrink-0 whitespace-nowrap text-xs text-iwb-charcoal/50">{t.booking.noDueDate}</span>
                      )}
                    </button>
                    {group?.context && <p className="-mt-1 pb-1 pl-[3.25rem] text-xs text-iwb-charcoal/60">{t.tasks.notYourLine}</p>}
                    {group && group.tasks.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={isOpen(booking.id)}
                        onClick={() => toggleTasks(booking.id)}
                        className={`mb-1.5 ml-[3.25rem] text-xs font-semibold hover:underline ${overdueCount(group.tasks) ? 'text-red-700' : 'text-iwb-green'}`}
                      >
                        {isOpen(booking.id) ? '▾' : '▸'} {w.nestedTasks(group.tasks.length)}
                        {overdueCount(group.tasks) > 0 && ` · ${w.overdueCount(overdueCount(group.tasks))}`}
                      </button>
                    )}
                    {group && isOpen(booking.id) && group.tasks.map((task) => (
                      <TaskItem key={task.id} task={task} showOwner nested head={booking.tripId ? tripHeads[booking.tripId] : undefined} />
                    ))}
                  </li>
    )
  }

  if (bookings.length === 0 && !(tasks?.length || contextLines.length)) {
    return (
      <p className="mt-6 rounded-2xl border border-dashed border-iwb-sand bg-white p-8 text-center text-sm text-iwb-charcoal/70">
        {showOwner ? t.myWork.allEmpty : t.myWork.empty}
        {withTasks && (
          <span className="mt-3 block">
            <AddTaskButton related={[{ id: null, label: t.tasks.relatedNone }]} />
          </span>
        )}
      </p>
    )
  }

  return (
    <div className="mt-4 flex flex-wrap items-start gap-5">
      <div className="min-w-0 flex-[999_1_560px] space-y-5">
        {overview && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={w.searchPlaceholder}
                aria-label={w.searchPlaceholder}
                className="mr-2 min-h-9 w-full max-w-[280px] rounded-full border border-iwb-sand bg-white px-3 text-sm"
              />
              {showOwner && (
                <label className="mr-2 flex items-center gap-2 text-sm text-iwb-charcoal/80">
                  <span>{w.ownerLabel}</span>
                  <select
                    value={owner}
                    onChange={(e) => {
                      setOwner(e.target.value)
                      setTrip('')
                    }}
                    className="min-h-9 max-w-[260px] rounded-full border border-iwb-sand bg-white px-3 text-sm"
                  >
                    <option value="">{w.allOwners(bookings.length)}</option>
                    {owners.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.id === userId ? `${option.name} (${w.me})` : option.name} ({option.count})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {trips.length > 1 && (
                <label className="mr-2 flex items-center gap-2 text-sm text-iwb-charcoal/80">
                  <span>{w.tripLabel}</span>
                  <select
                    value={trip}
                    onChange={(e) => setTrip(e.target.value)}
                    className="min-h-9 max-w-[260px] rounded-full border border-iwb-sand bg-white px-3 text-sm"
                  >
                    <option value="">{w.allTrips(trips.length)}</option>
                    {trips.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {withTasks && <AddTaskButton related={addTaskChoices} className="order-last ml-auto" />}
              {withTasks && (
                <button type="button" onClick={() => setAll(!allOpen)} className="order-last min-h-9 rounded-full border border-iwb-sand bg-white px-3 text-sm hover:border-iwb-apricot">
                  {allOpen ? w.collapseAll : w.expandAll}
                </button>
              )}
              {withTasks && (
                <span role="group" aria-label={w.viewLabel} className="order-last flex overflow-hidden rounded-full border border-iwb-sand text-sm">
                  {(['due', 'trip'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={view === value}
                      onClick={() => setView(value)}
                      className={`min-h-9 px-3 ${view === value ? 'bg-iwb-green text-iwb-canvas' : 'bg-white hover:bg-iwb-canvas'}`}
                    >
                      {w.views[value]}
                    </button>
                  ))}
                </span>
              )}
              {WORK_FILTERS.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={`min-h-9 rounded-full border px-3 text-sm ${
                    filter === value ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand bg-white hover:border-iwb-apricot'
                  }`}
                >
                  {w.filters[value]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Stat value={stats.overdue} label={w.stats.overdue} tone="text-red-700" onClick={() => setFilter('overdue')} />
              <Stat value={stats.today} label={w.stats.today} tone="text-amber-700" onClick={() => setFilter('today')} />
              <Stat value={stats.week} label={w.stats.week} tone="text-iwb-green" onClick={() => setFilter('week')} />
              <Stat value={stats.waiting} label={w.stats.waiting} tone="text-iwb-green" onClick={() => setFilter('waiting')} />
            </div>
          </>
        )}

        {withTasks && view === 'trip' && (
          <>
            {tripView.trips.map((tg) => (
              <section key={tg.tripId} aria-label={tg.head.clientName ?? tg.head.name} className="overflow-hidden rounded-2xl border border-iwb-sand bg-white">
                <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-iwb-sand bg-iwb-canvas/60 px-4 py-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl leading-tight text-iwb-green">{tg.head.clientName ?? tg.head.name}</h2>
                    <p className="text-xs text-iwb-charcoal/70">
                      {[tg.head.clientName ? tg.head.name : null, w.travelDates(tg.head.departureDate, tg.head.returnDate), tg.bookers.length ? w.bookers(tg.bookers.join(', ')) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="flex items-center gap-2">
                    {/* A task for this trip, or one of its lines (team notes, Dec 12 2026). */}
                    <AddTaskButton
                      related={[
                        { id: tg.tripId, label: t.tasks.relatedTrip(tg.head.name) },
                        ...tg.categories.flatMap((c) => c.groups).map((g) => ({ id: g.line.id, label: t.tasks.relatedLine(g.line.taskTitle ?? g.line.name) })),
                        none,
                      ]}
                    />
                    <span className="rounded-full bg-iwb-sand px-2.5 py-0.5 text-xs font-semibold text-iwb-green">{w.openCount(tg.open)}</span>
                  </span>
                </header>
                {tg.tripTasks.length > 0 && (
                  <ul className="border-b border-iwb-sand">
                    {tg.tripTasks.map((task) => (
                      <li key={task.id} className="border-t border-iwb-sand/60 first:border-t-0">
                        <TaskItem task={task} showOwner head={task.tripId ? tripHeads[task.tripId] : undefined} />
                      </li>
                    ))}
                  </ul>
                )}
                {/* Each category its own block, spaced apart (team notes, Dec 15 2026: "like Asana"). */}
                {tg.categories.length > 0 && (
                  <div className="space-y-3 bg-iwb-canvas/40 p-3">
                    {tg.categories.map(({ category, groups: lines }) => (
                      <div key={category} className="overflow-hidden rounded-xl border border-iwb-sand bg-white shadow-sm">
                        <h3 className="flex items-center justify-between border-b border-l-4 border-iwb-sand border-l-iwb-green bg-iwb-sand/40 px-4 py-2 text-sm font-bold text-iwb-green">
                          <span>{w.categories[category]}</span>
                          <span className="rounded-full bg-white px-2 text-xs font-semibold text-iwb-charcoal/70">{lines.length}</span>
                        </h3>
                        <ul>{lines.map((g) => lineItem(g.line, g, true))}</ul>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ))}
            {tripView.noTrip.length > 0 && (
              <section>
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{t.tasks.otherTasks} · {tripView.noTrip.length}</h2>
                <ul className="overflow-hidden rounded-2xl border border-iwb-sand bg-white">
                  {tripView.noTrip.map((task) => (
                    <li key={task.id} className="border-t border-iwb-sand first:border-t-0">
                      <TaskItem task={task} showOwner head={task.tripId ? tripHeads[task.tripId] : undefined} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        {!(withTasks && view === 'trip') && groups.map(({ bucket, items, nested }) => (
          <section key={bucket}>
            <h2
              className={`mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${
                bucket === 'overdue' ? 'text-red-700' : 'text-iwb-charcoal/70'
              }`}
            >
              {t.buckets[bucket]}
              <span className="rounded-full bg-iwb-sand px-2 text-xs font-semibold normal-case tracking-normal text-iwb-green">
                {items.length}
              </span>
            </h2>
            <ul className="overflow-hidden rounded-2xl border border-iwb-sand bg-white">
              {items.map((booking) => lineItem(booking, nestedFor(nested, booking.id)))}
            </ul>
          </section>
        ))}
        {withTasks && view === 'due' && otherTasks.length > 0 && (
          <section>
            <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
              {t.tasks.otherTasks}
              <span className="rounded-full bg-iwb-sand px-2 text-xs font-semibold normal-case tracking-normal text-iwb-green">{otherTasks.length}</span>
            </h2>
            <ul className="overflow-hidden rounded-2xl border border-iwb-sand bg-white">
              {otherTasks.map((task) => (
                <li key={task.id} className="border-t border-iwb-sand first:border-t-0">
                  <TaskItem task={task} showOwner head={task.tripId ? tripHeads[task.tripId] : undefined} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {(withTasks ? lineGroups.length + otherTasks.length === 0 : visible.length === 0) && (
          <p className="rounded-2xl border border-dashed border-iwb-sand bg-white p-8 text-center text-sm text-iwb-charcoal/70">
            {w.nothingHere}
          </p>
        )}
      </div>

      {openId && openDetail && (
        <BookingDrawer
          key={openId}
          booking={openDetail}
          onClose={() => setOpenId(null)}
          flags={openDetail.tripId ? flagsForLine(flagsByTrip[openDetail.tripId] ?? [], openDetail.componentType) : []}
          travellers={openDetail.tripId ? (travellersByTrip[openDetail.tripId] ?? []) : []}
          reassignOptions={reassignOptions}
          tripHead={openDetail.tripId ? tripHeads[openDetail.tripId] : undefined}
          meId={userId ?? null}
        />
      )}
    </div>
  )
}

function Stat({ value, label, tone, onClick }: { value: number; label: string; tone: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-2xl border border-iwb-sand bg-white px-3.5 py-3 text-left hover:border-iwb-apricot"
    >
      <b className={`block text-2xl leading-tight ${tone}`}>{value}</b>
      <span className="text-xs text-iwb-charcoal/70">{label}</span>
    </button>
  )
}
