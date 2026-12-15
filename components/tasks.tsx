'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import { loadSubtasksAction, loadTaskAssigneesAction, loadTasksForAction, saveTaskAction, setTaskDoneAction, type TaskResult } from '@/app/task-actions'
import { useWorking } from '@/components/working'
import { useStrings } from '@/lib/i18n/client'
import type { AppTask, TaskInput } from '@/lib/tasks'
import type { TripHead } from '@/lib/by-trip'
import { taskDate } from '@/lib/task-date'

/** A record a new task can be related to, as the form offers it. */
export interface RelatedChoice {
  id: string | null
  label: string
}

const field = 'mt-0.5 w-full rounded-xl border border-iwb-sand px-3 py-1.5 text-sm disabled:opacity-50'
const primary = 'rounded-full bg-iwb-green px-4 py-1.5 font-button font-bold text-sm text-iwb-cream hover:opacity-90 disabled:opacity-50'
const quiet = 'rounded-full px-3 py-1.5 text-sm text-iwb-charcoal/70 hover:bg-iwb-canvas'

let assigneesCache: Promise<{ people: Array<{ id: string; name: string }>; me: string }> | null = null
function useAssignees() {
  const [data, setData] = useState<{ people: Array<{ id: string; name: string }>; me: string } | null>(null)
  useEffect(() => {
    assigneesCache ??= loadTaskAssigneesAction().catch((error) => {
      assigneesCache = null
      throw error
    })
    let live = true
    assigneesCache.then((d) => live && setData(d)).catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return data
}

/**
 * A task in a panel over the page: the form (new or edit) and, for an existing task, Complete or
 * Reopen. `children` is where a task's own content goes below the form (subtasks).
 */
export function TaskPanel({
  task,
  related,
  onClose,
  onSaved,
  children,
  defaults,
  head,
}: {
  task: AppTask | null
  /** For a new task: what it can be related to (first is the default). */
  related: readonly RelatedChoice[]
  onClose: () => void
  onSaved?: (task: AppTask | null) => void
  children?: React.ReactNode
  defaults?: Partial<Pick<TaskInput, 'ownerId' | 'parentId'>>
  /** Client and travel dates, shown at the top of the card. */
  head?: TripHead
}) {
  /** Wider card; remembered per browser (Peter, Dec 11 2026). */
  const [wide, setWideState] = useState(false)
  useEffect(() => {
    if (window.localStorage.getItem('iwb.taskCardWide') === '1') setWideState(true)
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const setWide = (next: boolean) => {
    setWideState(next)
    window.localStorage.setItem('iwb.taskCardWide', next ? '1' : '0')
  }
  const all = useStrings()
  const t = all.tasks
  const working = useWorking()
  const router = useRouter()
  const assignees = useAssignees()
  const [form, setForm] = useState<TaskInput>({
    subject: task?.subject ?? '',
    ownerId: task?.ownerId ?? defaults?.ownerId ?? '',
    dueDate: task?.dueDate ?? '',
    notes: task?.notes ?? '',
    relatedId: task ? task.relatedId : (related[0]?.id ?? null),
    parentId: task ? null : (defaults?.parentId ?? null),
  })
  const [error, setError] = useState<string | null>(null)
  const ownerId = form.ownerId || assignees?.me || ''
  const busy = working.busy

  function finish(result: TaskResult, toast: string) {
    if (!result.ok) {
      setError(result.error)
      working.toast(result.error, 'error')
      return
    }
    working.toast(toast)
    onSaved?.(result.task)
    router.refresh()
    onClose()
  }

  function save() {
    setError(null)
    void working.run(t.save, async () => finish(await saveTaskAction(task?.id ?? null, { ...form, ownerId }), t.saved))
  }

  function done(next: boolean) {
    if (!task) return
    setError(null)
    void working.run(t.save, async () => finish(await setTaskDoneAction(task.id, next), next ? t.done : t.reopened))
  }

  const relatedLabel = task
    ? task.relatedKind === 'trip'
      ? t.relatedTrip(task.relatedName ?? '')
      : task.relatedKind === 'line'
        ? t.relatedLine(task.relatedName ?? '')
        : t.relatedNone
    : null

  const title = form.parentId ? t.addSubtaskTitle : task?.parentId ? t.subtaskTitle : task ? t.editTitle : t.addTitle
  // Portalled to <body>: inside a list row, an ancestor's opacity or stacking context (the dimmed
  // "not your booking" rows) made the panel see-through with rows painted over it (Peter, Dec 11).
  if (typeof document === 'undefined') return null
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-16">
      <div className={`w-full ${wide ? 'max-w-[900px]' : 'max-w-lg'} rounded-3xl bg-white p-5 shadow-xl`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xl text-iwb-green">{title}</h2>
          <button type="button" onClick={() => setWide(!wide)} className="ml-auto hidden rounded-lg px-2 py-1 text-sm text-iwb-green hover:bg-iwb-canvas lg:block">
            {wide ? `⇥ ${all.work.smaller}` : `⤢ ${all.work.expand}`}
          </button>
          {task?.closed && <span className="rounded-full bg-iwb-sand px-2 text-xs font-semibold text-iwb-green">{t.completed}</span>}
        </div>
        {(head?.clientName || task?.tripName) && (
          <p className="mt-1 text-sm font-semibold uppercase tracking-wider text-iwb-apricot">
            {head?.clientName ?? task?.tripName}
            {head?.departureDate && <span className="ml-2 font-normal normal-case tracking-normal text-iwb-charcoal/70">{all.work.travelDates(head.departureDate, head.returnDate)}</span>}
          </p>
        )}
        {task?.ownerName && <p className="text-sm text-iwb-charcoal/80">{t.forWhom(task.ownerName)}</p>}
        {task?.tripId && (
          <a
            href={`/trips/${task.tripId}/preview`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-iwb-green underline underline-offset-2 hover:text-iwb-apricot"
          >
            {t.previewTrip} ↗
          </a>
        )}
        {task?.parentSubject && <p className="mt-1 text-sm text-iwb-charcoal/70">↳ {task.parentSubject}</p>}
        <div className="mt-3 space-y-2.5 text-sm">
          <label className="block">
            <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{t.subject}</span>
            <input value={form.subject} maxLength={255} autoFocus disabled={busy} onChange={(e) => setForm({ ...form, subject: e.target.value })} className={field} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{t.assignee}</span>
              <select value={ownerId} disabled={busy || !assignees} onChange={(e) => setForm({ ...form, ownerId: e.target.value })} className={field}>
                {!assignees && <option value={ownerId}>{t.loading}</option>}
                {assignees?.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === assignees.me ? `${p.name} (${t.me})` : p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{t.due}</span>
              <input type="date" value={form.dueDate ?? ''} disabled={busy} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={field} />
            </label>
          </div>
          <label className="block">
            <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{t.related}</span>
            {task ? (
              <p className="mt-0.5">{relatedLabel}</p>
            ) : (
              <select
                value={form.relatedId ?? ''}
                disabled={busy || related.length < 2}
                onChange={(e) => setForm({ ...form, relatedId: e.target.value || null })}
                className={field}
              >
                {related.map((r) => (
                  <option key={r.id ?? 'none'} value={r.id ?? ''}>
                    {r.label}
                  </option>
                ))}
              </select>
            )}
          </label>
          <label className="block">
            <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{t.notes}</span>
            <textarea value={form.notes} rows={3} disabled={busy} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={field} />
          </label>
          {error && <p className="text-red-700">{error}</p>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy || !form.subject.trim() || !ownerId} onClick={save} className={primary}>
            {task ? t.save : t.create}
          </button>
          {task && (
            <button type="button" disabled={busy} onClick={() => done(!task.closed)} className="rounded-full border border-iwb-green px-4 py-1.5 font-button font-bold text-sm text-iwb-green hover:bg-iwb-canvas disabled:opacity-50">
              {task.closed ? t.reopen : t.complete}
            </button>
          )}
          <button type="button" onClick={onClose} className={`ml-auto ${quiet}`}>
            {task ? t.close : t.cancel}
          </button>
        </div>
        {/* One level deep: a top-level task lists its subtasks; a subtask has none. */}
        {task && !task.parentId && <Subtasks parent={task} />}
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** A task's subtasks in its panel: tick to complete or reopen, and Add subtask. */
function Subtasks({ parent }: { parent: AppTask }) {
  const t = useStrings().tasks
  const working = useWorking()
  const [items, setItems] = useState<AppTask[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function load() {
    loadSubtasksAction(parent.id).then((list) => setItems(list ?? [])).catch(() => setItems([]))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [parent.id])

  function tick(task: AppTask) {
    setError(null)
    void working.run(t.save, async () => {
      const result = await setTaskDoneAction(task.id, !task.closed)
      if (!result.ok) setError(result.error)
      load()
    })
  }

  const related: RelatedChoice[] = [
    {
      id: parent.relatedId,
      label: parent.relatedKind === 'trip' ? t.relatedTrip(parent.relatedName ?? '') : parent.relatedKind === 'line' ? t.relatedLine(parent.relatedName ?? '') : t.relatedNone,
    },
  ]

  return (
    <section aria-label={t.subtasks} className="mt-5 border-t border-iwb-sand pt-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
          {t.subtasks}
          {items ? ` (${items.filter((i) => !i.closed).length}/${items.length})` : ''}
        </h3>
        <button type="button" disabled={working.busy || parent.closed} onClick={() => setAdding(true)} className="rounded-full border border-iwb-sand px-3 py-1 font-button font-bold text-xs text-iwb-green hover:border-iwb-apricot disabled:opacity-50">
          {t.addSubtask}
        </button>
      </div>
      {error && <p className="mt-1 text-red-700">{error}</p>}
      {items === null && <p className="mt-1 text-iwb-charcoal/60">{t.loading}</p>}
      {items && items.length === 0 && <p className="mt-1 text-iwb-charcoal/60">{t.noSubtasks}</p>}
      {items && items.length > 0 && (
        <ul className="mt-1 space-y-1">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <input type="checkbox" checked={item.closed} disabled={working.busy} onChange={() => tick(item)} aria-label={item.subject} className="h-4 w-4 accent-iwb-green" />
              <span className={item.closed ? 'text-iwb-charcoal/50 line-through' : ''}>{item.subject}</span>
              <span className="ml-auto text-xs text-iwb-charcoal/60">{[item.ownerName, taskDate(item.dueDate)].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <TaskPanel task={null} related={related} defaults={{ ownerId: parent.ownerId, parentId: parent.id }} onClose={() => setAdding(false)} onSaved={load} />
      )}
    </section>
  )
}

/** "+ Add task" and its panel. */
export function AddTaskButton({ related, className = '', onSaved }: { related: readonly RelatedChoice[]; className?: string; onSaved?: (task: AppTask | null) => void }) {
  const t = useStrings().tasks
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`rounded-full border border-iwb-sand px-3 py-1 font-button font-bold text-xs text-iwb-green hover:border-iwb-apricot ${className}`}>
        {t.add}
      </button>
      {open && <TaskPanel task={null} related={related} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  )
}

/** One task row: badge, title, due, who it's for, and the trip. */
function TaskRow({ task, onOpen, showOwner, underLine = false }: { task: AppTask; onOpen: () => void; showOwner?: boolean; underLine?: boolean }) {
  const t = useStrings().tasks
  return (
    <button type="button" onClick={onOpen} className="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-iwb-canvas">
      <span className="shrink-0 rounded-md bg-iwb-green/10 px-1.5 py-1 text-[11px] font-bold text-iwb-green">{t.badge}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold text-iwb-green">
          {task.subject}
          {task.openSubtasks > 0 && (
            <span className="ml-2 rounded-full bg-iwb-sand px-2 align-middle text-[11px] font-semibold text-iwb-green">{t.subtaskCount(task.openSubtasks)}</span>
          )}
        </span>
        <span className="flex flex-wrap gap-x-2 text-xs text-iwb-charcoal/70">
          {task.parentSubject && <span>↳ {task.parentSubject}</span>}
          {task.relatedKind === 'line' && !underLine && <span>{task.relatedName}</span>}
          {task.tripName && !underLine && <span>· {t.onTrip(task.tripName)}</span>}
          {showOwner && task.ownerName && <span className="font-semibold text-iwb-green">· {t.forWhom(task.ownerName)}</span>}
        </span>
      </span>
      {task.dueDate && <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-iwb-charcoal/70">{taskDate(task.dueDate)}</span>}
    </button>
  )
}

/**
 * Open tasks on a booking line or a trip (and its lines), loaded when shown, with Add task.
 * `relatedIds` are what to list; `choices` are what a new task can be related to.
 */
export function RelatedTasks({ relatedIds, choices }: { relatedIds: readonly string[]; choices: readonly RelatedChoice[] }) {
  const t = useStrings().tasks
  const [tasks, setTasks] = useState<AppTask[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<AppTask | null>(null)
  const key = relatedIds.join(',')

  function load() {
    loadTasksForAction([...relatedIds])
      .then((list) => (list ? setTasks(list) : setFailed(true)))
      .catch(() => setFailed(true))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [key])

  return (
    <section aria-label={t.title} className="text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
          {t.title}
          {tasks ? ` (${tasks.length})` : ''}
        </h3>
        <AddTaskButton related={choices} onSaved={load} />
      </div>
      {tasks === null && !failed && <p className="mt-1 text-iwb-charcoal/60">{t.loading}</p>}
      {failed && <p className="mt-1 text-red-700">{t.loadFailed}</p>}
      {tasks && tasks.length === 0 && <p className="mt-1 text-iwb-charcoal/60">{t.none}</p>}
      {tasks && tasks.length > 0 && (
        <ul className="mt-1 divide-y divide-iwb-sand/60 rounded-xl border border-iwb-sand">
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskRow task={task} showOwner onOpen={() => setOpen(task)} />
            </li>
          ))}
        </ul>
      )}
      {open && <TaskPanel task={open} related={[]} onClose={() => setOpen(null)} onSaved={load} />}
    </section>
  )
}

/**
 * A task in the one My tasks list: the row (opens its panel), and its subtasks collapsed to a
 * count, expanded on click (loaded then, one query).
 */
export function TaskItem({ task, showOwner = false, nested = false, head }: { task: AppTask; showOwner?: boolean; nested?: boolean; head?: TripHead }) {
  const t = useStrings().tasks
  const [open, setOpen] = useState<AppTask | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [subtasks, setSubtasks] = useState<AppTask[] | null>(null)

  function toggle() {
    const next = !expanded
    setExpanded(next)
    if (next && subtasks === null) loadSubtasksAction(task.id).then((list) => setSubtasks(list ?? [])).catch(() => setSubtasks([]))
  }

  return (
    <div className={nested ? 'border-t border-dashed border-iwb-sand/80 pl-10' : ''}>
      <TaskRow task={task} showOwner={showOwner} underLine={nested} onOpen={() => setOpen(task)} />
      {task.openSubtasks > 0 && (
        <button type="button" onClick={toggle} aria-expanded={expanded} className="-mt-1 mb-1 ml-3.5 text-xs text-iwb-green hover:underline">
          {expanded ? '▾' : '▸'} {t.subtaskCount(task.openSubtasks)}
        </button>
      )}
      {expanded && (
        <ul className="mb-2 ml-8 space-y-0.5 text-sm">
          {subtasks === null && <li className="text-iwb-charcoal/60">{t.loading}</li>}
          {subtasks?.map((sub) => (
            <li key={sub.id}>
              <button type="button" onClick={() => setOpen(sub)} className={`text-left hover:underline ${sub.closed ? 'text-iwb-charcoal/50 line-through' : 'text-iwb-green'}`}>
                ↳ {sub.subject}
              </button>
              <span className="ml-2 text-xs text-iwb-charcoal/60">{[sub.ownerName, taskDate(sub.dueDate)].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      {open && <TaskPanel task={open} related={[]} head={head} onClose={() => setOpen(null)} />}
    </div>
  )
}
