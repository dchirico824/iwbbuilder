import { createClient } from '@/lib/salesforce/client'
import { getSession } from '@/lib/auth/session'
import { listCities, listStays, listTransfers, listRecommendations } from '@/lib/salesforce/library'
import { loadTripLines, type TemplateLine } from '@/lib/salesforce/templates'

export const dynamic = 'force-dynamic'

function groupByDay(lines: TemplateLine[]): Array<[number | null, TemplateLine[]]> {
  const byDay = new Map<number | null, TemplateLine[]>()
  for (const line of lines) {
    const existing = byDay.get(line.day)
    if (existing) existing.push(line)
    else byDay.set(line.day, [line])
  }
  return [...byDay.entries()].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
}

export default async function BuildPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ city?: string }>
}) {
  await getSession()
  const { id } = await params
  const { city } = await searchParams

  const client = createClient()
  const [lines, cities] = await Promise.all([loadTripLines(client, id), listCities(client)])

  // The library only loads once a city is chosen — there is no useful "all cities" list.
  const [stays, transfers, recommendations] = city
    ? await Promise.all([
        listStays(client, city),
        listTransfers(client, city),
        listRecommendations(client, city),
      ])
    : [[], [], []]

  const days = groupByDay(lines)

  return (
    <main className="flex h-screen">
      <section className="flex-1 overflow-y-auto p-6">
        <header className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold">Build</h1>
          {/* Live line count: 200+ lines is the friction this tab exists to remove. */}
          <span className="text-sm text-stone-500">{lines.length} lines</span>
        </header>

        {days.map(([day, dayLines]) => (
          <div key={day ?? 'unassigned'} className="mt-6">
            <h2 className="text-sm font-medium text-stone-500">
              {day === null ? 'No day' : `Day ${day}`}
            </h2>
            <ul className="mt-2 space-y-1">
              {dayLines.map((line) => (
                <li
                  key={line.id}
                  className="rounded border border-stone-200 bg-white px-3 py-2 text-sm"
                >
                  <span className="text-stone-400">{line.recordTypeName}</span>{' '}
                  {line.itineraryTitle ?? line.supplierName ?? '—'}
                  {line.optionNumber !== null && line.choiceId && (
                    <span className="ml-2 text-xs text-stone-500">
                      option {line.optionNumber}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {lines.length === 0 && <p className="mt-6 text-sm text-stone-500">No lines yet.</p>}
      </section>

      <aside className="w-96 overflow-y-auto border-l border-stone-200 bg-white p-6">
        <h2 className="text-sm font-medium">Library</h2>
        <form className="mt-3">
          <select
            name="city"
            defaultValue={city ?? ''}
            className="w-full rounded border border-stone-300 px-2 py-1 text-sm"
          >
            <option value="">Pick a city…</option>
            {cities.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
          <button type="submit" className="mt-2 w-full rounded bg-stone-900 px-3 py-1 text-sm text-white">
            Show places
          </button>
        </form>

        <LibrarySection title="Stays">
          {stays.map((stay) => (
            <li key={stay.id} className="py-1">
              {stay.name}
              {stay.rating && <span className="ml-2 text-stone-500">{stay.rating}★</span>}
              {stay.recommendedLabel && (
                <span className="ml-2 text-stone-400">{stay.recommendedLabel}</span>
              )}
            </li>
          ))}
        </LibrarySection>

        <LibrarySection title="Transfers">
          {transfers.map((transfer) => (
            <li key={transfer.id} className="py-1">
              {transfer.name}
            </li>
          ))}
        </LibrarySection>

        <LibrarySection title="Recommendations">
          {recommendations.slice(0, 50).map((place) => (
            <li key={place.id} className="py-1">
              {place.name}
              {place.neighborhood && (
                <span className="ml-2 text-stone-400">{place.neighborhood}</span>
              )}
            </li>
          ))}
        </LibrarySection>
      </aside>
    </main>
  )
}

function LibrarySection({ title, children }: { title: string; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children : [children]
  return (
    <div className="mt-6">
      <h3 className="text-xs font-medium uppercase tracking-wide text-stone-500">{title}</h3>
      <ul className="mt-1 text-sm">
        {items.length > 0 ? items : <li className="py-1 text-stone-400">—</li>}
      </ul>
    </div>
  )
}
