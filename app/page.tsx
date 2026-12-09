import Link from 'next/link'

import { getSession } from '@/lib/auth/session'
import { listTrips } from '@/lib/salesforce/trip'
import { listLiveTemplates } from '@/lib/salesforce/templates'
import { strings } from '@/lib/i18n'

export const dynamic = 'force-dynamic'

/**
 * Trips: the way into a trip. Builders land on Build, everyone else on Bookings — the trip
 * page itself is the same for both (docs/roles.md).
 */
export default async function TripsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const t = strings()
  const session = await getSession()
  const q = ((await searchParams).q ?? '').trim()

  const [trips, templates] = await Promise.all([
    listTrips(session.sf, q),
    session.can.build && !q ? listLiveTemplates(session.sf) : Promise.resolve([]),
  ])
  const tab = session.can.build ? 'build' : 'bookings'

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-semibold">{t.trips.title}</h1>

      <form method="get" className="mt-4 flex gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder={t.trips.searchPlaceholder}
          className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm"
        />
        <button type="submit" className="rounded bg-stone-800 px-4 py-2 text-sm text-white hover:bg-stone-700">
          {t.trips.search}
        </button>
      </form>
      <p className="mt-2 text-xs text-stone-500">{q ? t.trips.resultsHint(q) : t.trips.recentHint}</p>

      <table className="mt-3 w-full overflow-hidden rounded border border-stone-200 bg-white text-sm">
        <thead className="bg-stone-100 text-left text-xs uppercase text-stone-500">
          <tr>
            <th className="px-4 py-2 font-medium">{t.trips.name}</th>
            <th className="px-4 py-2 font-medium">{t.trips.stage}</th>
            <th className="px-4 py-2 font-medium">{t.trips.departure}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-200">
          {trips.map((trip) => (
            <tr key={trip.id} className="hover:bg-stone-50">
              <td className="px-4 py-2">
                <Link href={`/trips/${trip.id}/${tab}` as never} className="text-stone-900 underline-offset-2 hover:underline">
                  {trip.name}
                </Link>
              </td>
              <td className="px-4 py-2 text-stone-600">{trip.stage}</td>
              <td className="px-4 py-2 text-stone-600">{trip.departureDate}</td>
            </tr>
          ))}
          {trips.length === 0 && (
            <tr>
              <td colSpan={3} className="px-4 py-3 text-stone-500">
                {t.trips.empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {templates.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-medium text-stone-600">{t.trips.templatesTitle}</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {templates.map((template) => (
              <li key={template.id} className="rounded border border-stone-200 bg-white px-2 py-1 text-xs text-stone-600">
                {template.name}
                {template.nights !== null && <span className="ml-1 text-stone-400">· {t.trips.nights(template.nights)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
