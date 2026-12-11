'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

import { useStrings } from '@/lib/i18n/client'
import { useWorking } from '@/components/working'
import { CHECKLIST_GROUPS, groupChecklist } from '@/lib/checklist'
import type { ChecklistItem } from '@/lib/salesforce/trip'
import { STATUS_CLASS, statusColour } from '@/lib/status-colour'
import { toggleChecklistItem } from './actions'

/** The trip's checklist by due date, with a tick per item (shared save feedback, components/working.tsx). */
export function ChecklistView({
  tripId,
  items,
  today,
  amberDays,
  canEdit,
}: {
  tripId: string
  items: ChecklistItem[]
  today: string
  amberDays: number
  canEdit: boolean
}) {
  const t = useStrings()
  const c = t.checklist
  const router = useRouter()
  const working = useWorking()
  // Ticks show at once; the server confirms (or the tick goes back).
  const [local, setLocal] = useState<Record<string, boolean>>({})
  const current = items.map((item) => (item.id in local ? { ...item, complete: local[item.id] } : item))
  const groups = groupChecklist(current, today)
  const open = current.filter((item) => !item.complete).length

  function toggle(item: ChecklistItem, complete: boolean) {
    setLocal({ ...local, [item.id]: complete })
    void working.run(t.working.saving, async () => {
      const result = await toggleChecklistItem(tripId, item.id, complete)
      if (result.ok) {
        working.toast(complete ? c.ticked : c.unticked)
        router.refresh()
      } else {
        setLocal((now) => {
          const next = { ...now }
          delete next[item.id]
          return next
        })
        working.toast(result.error, 'error')
      }
    })
  }

  return (
    <main className="p-6">
      <div className="iwb-card">
        <h2 className="font-display text-xl text-iwb-green">{c.title}</h2>
        <p className="mt-1 text-sm text-iwb-charcoal/70">
          {open} {c.open.toLowerCase()} · {current.length - open} {c.done.toLowerCase()}
        </p>
        <p className="mt-1 text-xs text-iwb-charcoal/60">{canEdit ? c.generated : c.readOnly}</p>

        {CHECKLIST_GROUPS.map((group) =>
          groups[group].length === 0 ? null : (
            <section key={group} className="mt-5">
              <h3 className={`text-xs font-semibold uppercase tracking-wide ${group === 'overdue' ? 'text-red-700' : 'text-iwb-charcoal/70'}`}>
                {c.groups[group]} · {groups[group].length}
              </h3>
              <ul className="mt-2 divide-y divide-iwb-sand/60 rounded-2xl border border-iwb-sand bg-white">
                {groups[group].map((item) => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-iwb-green"
                      checked={item.complete}
                      disabled={!canEdit || working.busy}
                      onChange={(e) => toggle(item, e.target.checked)}
                      aria-label={item.complete ? c.untick(item.question ?? item.name) : c.tick(item.question ?? item.name)}
                    />
                    <span className={`min-w-0 flex-1 ${item.complete ? 'text-stone-400 line-through' : ''}`}>{item.question ?? item.name}</span>
                    <span className="shrink-0 text-iwb-charcoal/70">{item.ownerName ?? c.unowned}</span>
                    <span
                      className={`w-24 shrink-0 text-right ${
                        item.complete ? 'text-iwb-charcoal/50' : item.dueDate ? STATUS_CLASS[statusColour(item.dueDate, amberDays)] : 'text-iwb-charcoal/50'
                      }`}
                    >
                      {item.dueDate ?? c.noDue}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ),
        )}
      </div>
    </main>
  )
}
