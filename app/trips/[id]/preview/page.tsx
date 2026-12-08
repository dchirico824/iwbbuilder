import { createClient, soqlString } from '@/lib/salesforce/client'
import { getSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

interface PreviewLine {
  Id: string
  sugati__SB_Day__c: number | null
  sugati__SB_Itinerary_Title__c: string | null
  sugati__SB_Itinerary_At_A_Glance__c: string | null
  sugati__SB_Itinerary_Description__c: string | null
}

/**
 * Client preview — the Journey-style view the team used to get from Travefy.
 *
 * Read-only by construction: it renders the same itinerary fields the digital itinerary
 * reads, and writes nothing. Lines flagged Hide In Itinerary Day By Day are excluded, as
 * they are in the real client view.
 *
 * Note the itinerary title can be stale after a date change — phase 0 found that
 * IWB_Row_Text_Defaults sets it once on insert and never refreshes it. Fixing that is a
 * Flow change, not a change here; this page deliberately shows what the client would see.
 */
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  await getSession()
  const { id } = await params

  const lines = await createClient().soql<PreviewLine>(
    `SELECT Id, sugati__SB_Day__c, sugati__SB_Itinerary_Title__c,
            sugati__SB_Itinerary_At_A_Glance__c, sugati__SB_Itinerary_Description__c
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(id)}
       AND sugati__SB_Show_in_Itinerary__c = true
       AND sugati__SB_Hide_In_Itinerary_Day_By_Day__c = false
     ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST`,
  )

  const days = new Map<number | null, PreviewLine[]>()
  for (const line of lines) {
    const existing = days.get(line.sugati__SB_Day__c)
    if (existing) existing.push(line)
    else days.set(line.sugati__SB_Day__c, [line])
  }

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">Client preview</h1>
      <p className="mt-1 text-sm text-stone-500">What the traveller sees. Nothing here is editable.</p>

      {[...days.entries()]
        .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
        .map(([day, dayLines]) => (
          <section key={day ?? 'none'} className="mt-8">
            <h2 className="text-sm font-medium uppercase tracking-wide text-stone-500">
              {day === null ? 'Your trip' : `Day ${day}`}
            </h2>
            {dayLines.map((line) => (
              <article key={line.Id} className="mt-4 rounded border border-stone-200 bg-white p-4">
                <h3 className="font-medium">{line.sugati__SB_Itinerary_Title__c ?? '—'}</h3>
                {/* Sugati stores this copy as HTML, authored by the IWB team, not user input. */}
                {line.sugati__SB_Itinerary_At_A_Glance__c && (
                  <div
                    className="mt-2 text-sm text-stone-600"
                    dangerouslySetInnerHTML={{ __html: line.sugati__SB_Itinerary_At_A_Glance__c }}
                  />
                )}
              </article>
            ))}
          </section>
        ))}

      {lines.length === 0 && <p className="mt-8 text-sm text-stone-500">Nothing to show yet.</p>}
    </main>
  )
}
