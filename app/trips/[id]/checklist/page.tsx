import { getSession } from '@/lib/auth/session'
import { loadConfig } from '@/lib/salesforce/config'
import { listChecklist } from '@/lib/salesforce/trip'
import { STATUS_CLASS, statusColour } from '@/lib/status-colour'
import { strings } from '@/lib/i18n'

export const dynamic = 'force-dynamic'

/**
 * The Checklist tab: the same-every-trip steps, from Sugati's Checklist Items.
 *
 * Read-only here. Bookers see checklist status but may not edit it (docs/roles.md), and
 * completing an item is a Sugati-side action with its own rules, so the app shows state
 * rather than racing it.
 */
export default async function TripChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const t = strings()
  const session = await getSession()
  const { id } = await params
  const client = session.sf

  const [items, config] = await Promise.all([listChecklist(client, id), loadConfig(client)])

  if (items.length === 0) {
    return <main className="p-8 text-sm text-iwb-charcoal/70">{t.checklist.empty}</main>
  }

  const open = items.filter((item) => !item.complete)
  const done = items.filter((item) => item.complete)

  return (
    <main className="p-6">
      <div className="iwb-card overflow-x-auto">
        <h2 className="mb-4 font-display text-xl text-iwb-green">{t.checklist.title}</h2>
      <p className="text-sm text-iwb-charcoal/70">
        {open.length} {t.checklist.open.toLowerCase()} · {done.length} {t.checklist.done.toLowerCase()}
      </p>

      <ul className="mt-4 divide-y divide-iwb-sand/60 rounded-2xl border border-iwb-sand bg-white">
        {[...open, ...done].map((item) => (
          <li key={item.id} className="flex items-baseline justify-between px-4 py-3 text-sm">
            <span className={item.complete ? 'text-stone-400 line-through' : ''}>
              {item.question ?? item.name}
              {item.category && <span className="ml-2 text-iwb-charcoal/50">{item.category}</span>}
            </span>
            <span className="shrink-0 text-right text-iwb-charcoal/70">
              <span className="mr-3">{item.ownerName ?? t.checklist.unowned}</span>
              {item.complete ? (
                <span className="text-iwb-charcoal/50">{t.checklist.done}</span>
              ) : (
                <span className={STATUS_CLASS[statusColour(item.dueDate, config.statusAmberDays)]}>
                  {item.dueDate ?? t.booking.noDueDate}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      </div>
    </main>
  )
}
