import { getSession } from '@/lib/auth/session'
import { loadConfig } from '@/lib/salesforce/config'
import { listChecklist } from '@/lib/salesforce/trip'
import { getStrings } from '@/lib/i18n/server'
import { ChecklistView } from './checklist-view'

export const dynamic = 'force-dynamic'

/**
 * The Checklist tab: the trip's Sugati Checklist Items, created at Contract Signed (and the proposal
 * review at Itinerary Approved) by IWBChecklistGenerator in Salesforce (docs/checklist.md). Grouped
 * by due date; roles that may edit the checklist tick items done (docs/roles.md), others only see.
 */
export default async function TripChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const t = (await getStrings())
  const session = await getSession()
  const { id } = await params
  const client = session.sf

  const [items, config] = await Promise.all([listChecklist(client, id), loadConfig(client)])

  if (items.length === 0) {
    return (
      <main className="p-8 text-sm text-iwb-charcoal/70">
        <p>{t.checklist.empty}</p>
        <p className="mt-1 text-xs">{t.checklist.generated}</p>
      </main>
    )
  }

  return (
    <ChecklistView
      tripId={id}
      items={items}
      today={new Date().toISOString().slice(0, 10)}
      amberDays={config.statusAmberDays}
      canEdit={session.can.editChecklist}
    />
  )
}
