import { getSession } from '@/lib/auth/session'
import { createClient } from '@/lib/salesforce/client'
import { listTravellers } from '@/lib/salesforce/trip'
import { strings } from '@/lib/i18n'

export const dynamic = 'force-dynamic'

/**
 * The Travelers tab.
 *
 * Two things earn their place here rather than being decoration. Missing dates of birth are
 * called out, because tickets and trains cannot be booked without them (spec section C) and
 * a booker discovering that at booking time is the failure this tab exists to prevent. And
 * red flags are shown per traveller, from the free-text Contact field that holds them today
 * — the multi-select replacement and its values are still owed by Derek (spec section G).
 */
export default async function TripTravelersPage({ params }: { params: Promise<{ id: string }> }) {
  const t = strings()
  await getSession()
  const { id } = await params

  const travellers = await listTravellers(createClient(), id)

  if (travellers.length === 0) {
    return <main className="p-8 text-sm text-stone-500">{t.travelers.empty}</main>
  }

  const missingDob = travellers.filter((traveller) => !traveller.dob).length

  return (
    <main className="p-8">
      {missingDob > 0 && (
        <p className="mb-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {t.travelers.dobWarning} ({missingDob})
        </p>
      )}

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
            <th className="py-2 pr-3 font-medium">{t.travelers.title}</th>
            <th className="py-2 pr-3 font-medium">{t.travelers.dob}</th>
            <th className="py-2 pr-3 font-medium">{t.travelers.age}</th>
            <th className="py-2 pr-3 font-medium">{t.travelers.occupancy}</th>
            <th className="py-2 font-medium">{t.trip.redFlags}</th>
          </tr>
        </thead>
        <tbody>
          {travellers.map((traveller) => (
            <tr key={traveller.id} className="border-b border-stone-100 align-top">
              <td className="py-2 pr-3">
                {traveller.fullName}
                {traveller.isLead && (
                  <span className="ml-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                    {t.travelers.lead}
                  </span>
                )}
              </td>
              <td className="py-2 pr-3">
                {traveller.dob ?? <span className="text-amber-700">{t.travelers.noDob}</span>}
              </td>
              <td className="py-2 pr-3 text-stone-600">{traveller.ageAtDeparture ?? '—'}</td>
              <td className="py-2 pr-3 text-stone-600">{traveller.occupancyType ?? '—'}</td>
              <td className="py-2 text-stone-600">
                {traveller.redFlags ? (
                  <span className="text-red-700">
                    <span aria-hidden>⚑</span> {traveller.redFlags}
                  </span>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}
