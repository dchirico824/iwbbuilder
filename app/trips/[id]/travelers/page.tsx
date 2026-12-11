import { getSession } from '@/lib/auth/session'
import { listTravellers } from '@/lib/salesforce/trip'
import { loadTravelerFlagConfig, loadTravelersForFlags } from '@/lib/salesforce/traveler-flags'
import { parseFlagNotes } from '@/lib/traveler-flags'
import { getStrings } from '@/lib/i18n/server'
import { TravelerNeedsEditor, TripFlagEditor, type EditableFlag } from './flag-editor'

export const dynamic = 'force-dynamic'

/**
 * The Travelers tab.
 *
 * Missing dates of birth are called out, because tickets and trains cannot be booked without
 * them (spec section C). Traveller flags are edited here: trip-level flags with a detail
 * ("Dietary: gluten free") for the whole party, and each traveller's dietary and mobility
 * answers, the same Sugati fields the post-signing form writes.
 */
export default async function TripTravelersPage({ params }: { params: Promise<{ id: string }> }) {
  const t = (await getStrings())
  const session = await getSession()
  const { id } = await params
  const canEdit = session.can.build || session.can.editChecklist

  const [travellers, flagConfig, people] = await Promise.all([
    listTravellers(session.sf, id),
    loadTravelerFlagConfig(session.sf),
    loadTravelersForFlags(session.sf, id),
  ])

  const active = flagConfig.filter((c) => c.active)
  const tripKeys = new Set((people.trip.manualFlags ?? '').split(';').map((k) => k.trim()).filter(Boolean))
  const notes = parseFlagNotes(people.trip.notes, active)
  const editable: EditableFlag[] = active.map((c) => ({
    key: c.key,
    icon: c.icon,
    label: t.travelerFlags.names[c.translationKey] ?? c.label,
    on: tripKeys.has(c.key) || notes.has(c.key),
    detail: (notes.get(c.key) ?? []).join('; '),
  }))
  const needs = new Map(people.travelers.map((p) => [p.id, p]))
  const missingDob = travellers.filter((traveller) => !traveller.dob).length

  return (
    <main className="p-6">
      <TripFlagEditor tripId={id} flags={editable} canEdit={canEdit} />

      <div className="iwb-card overflow-x-auto">
        <h2 className="mb-4 font-display text-xl text-iwb-green">{t.travelers.title}</h2>
        {travellers.length === 0 && <p className="text-sm text-iwb-charcoal/70">{t.travelers.empty}</p>}
        {missingDob > 0 && (
          <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {t.travelers.dobWarning} ({missingDob})
          </p>
        )}

        {travellers.length > 0 && (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-iwb-sand text-left text-xs uppercase tracking-wide text-iwb-charcoal/70">
                <th className="py-2 pr-3 font-medium">{t.travelers.title}</th>
                <th className="py-2 pr-3 font-medium">{t.travelers.dob}</th>
                <th className="py-2 pr-3 font-medium">{t.travelers.age}</th>
                <th className="py-2 pr-3 font-medium">{t.travelers.occupancy}</th>
                <th className="py-2 pr-3 font-medium">{t.travelerFlags.needs}</th>
                <th className="py-2 font-medium">{t.travelerFlags.otherNotes}</th>
              </tr>
            </thead>
            <tbody>
              {travellers.map((traveller) => {
                const need = needs.get(traveller.id)
                return (
                  <tr key={traveller.id} className="border-b border-iwb-sand/60 align-top">
                    <td className="py-2 pr-3">
                      {traveller.fullName}
                      {traveller.isLead && (
                        <span className="ml-2 rounded-2xl bg-iwb-sand px-1.5 py-0.5 text-xs text-iwb-charcoal/80">
                          {t.travelers.lead}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {traveller.dob ?? <span className="text-amber-700">{t.travelers.noDob}</span>}
                    </td>
                    <td className="py-2 pr-3 text-iwb-charcoal/80">{traveller.ageAtDeparture ?? '—'}</td>
                    <td className="py-2 pr-3 text-iwb-charcoal/80">{traveller.occupancyType ?? '—'}</td>
                    <td className="py-2 pr-3">
                      <TravelerNeedsEditor
                        tripId={id}
                        memberId={traveller.id}
                        name={traveller.fullName}
                        dietary={need?.dietaryRequirements ?? ''}
                        mobility={need?.mobilityRequirements ?? ''}
                        canEdit={canEdit}
                      />
                    </td>
                    <td className="py-2 text-iwb-charcoal/80">
                      {traveller.redFlags ? (
                        <span className="text-red-700">
                          <span aria-hidden>⚑</span> {traveller.redFlags}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </main>
  )
}
