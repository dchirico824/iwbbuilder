import { getSession } from '@/lib/auth/session'
import { listCities, listStays, listTransfers, listRecommendations } from '@/lib/salesforce/library'
import { listLiveTemplates, loadTripLines, type TemplateLine } from '@/lib/salesforce/templates'
import { getTripHeader } from '@/lib/salesforce/trip'
import { loadEnquiry, type Enquiry } from '@/lib/salesforce/enquiry'
import { strings } from '@/lib/i18n'
import { StartPanel } from './start-panel'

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
  const t = strings().build
  const session = await getSession()
  const { id } = await params
  const { city } = await searchParams

  const client = session.sf
  const [lines, cities] = await Promise.all([loadTripLines(client, id), listCities(client)])

  // An empty trip starts from a template (step 1). Only builders can lay one out.
  if (lines.length === 0 && session.can.build) {
    const [trip, templates, enquiry] = await Promise.all([
      getTripHeader(client, id),
      listLiveTemplates(client),
      loadEnquiry(client, id),
    ])
    return (
      <main className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <EnquiryCard enquiry={enquiry} />
        <StartPanel
          tripId={id}
          departureDate={trip?.departureDate ?? null}
          templates={templates}
          cities={cities}
        />
      </main>
    )
  }

  // The library only loads once a city is chosen — there is no useful "all cities" list.
  const [stays, transfers, recommendations] = city
    ? await Promise.all([
        listStays(client, city),
        listTransfers(client, city),
        listRecommendations(client, city),
      ])
    : [[], [], []]

  const days = groupByDay(lines)
  const dayCount = days.filter(([day]) => day !== null).length

  return (
    <main className="flex h-[calc(100vh-10rem)]">
      <section className="flex-1 overflow-y-auto p-6">
        <header className="flex items-baseline justify-between">
          <h2 className="font-display text-xl text-iwb-green">{t.title}</h2>
          {/* Live line count: 200+ lines is the friction this tab exists to remove. */}
          <span className="rounded-full bg-iwb-sand px-3 py-1 text-xs text-iwb-charcoal">
            {t.dayCount(dayCount)} · {t.lineCount(lines.length)}
          </span>
        </header>

        {days.map(([day, dayLines]) => (
          <div key={day ?? 'unassigned'} className="mt-6">
            <h3 className="font-display text-sm text-iwb-green">{day === null ? t.noDay : t.day(day)}</h3>
            <ul className="mt-2 space-y-1">
              {dayLines.map((line) => (
                <li key={line.id} className="rounded-xl border border-iwb-sand bg-white px-3 py-2 text-sm">
                  <span className="text-iwb-charcoal/60">{line.recordTypeName}</span>{' '}
                  {line.itineraryTitle ?? line.supplierName ?? '—'}
                  {line.optionNumber !== null && line.choiceId && (
                    <span className="ml-2 text-xs text-iwb-charcoal/60">{t.option(line.optionNumber)}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {lines.length === 0 && <p className="mt-6 text-sm text-iwb-charcoal/70">{t.noLines}</p>}
      </section>

      <aside className="w-96 overflow-y-auto border-l border-iwb-sand bg-white p-6">
        <h2 className="font-display text-sm text-iwb-green">{t.library}</h2>
        <form className="mt-3">
          <select
            name="city"
            defaultValue={city ?? ''}
            className="w-full rounded-full border border-iwb-sand px-3 py-1 text-sm"
          >
            <option value="">{t.pickCity}</option>
            {cities.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
          <button type="submit" className="iwb-button mt-2 w-full">
            {t.showPlaces}
          </button>
        </form>

        <LibrarySection title={t.stays}>
          {stays.map((stay) => (
            <li key={stay.id} className="py-1">
              {stay.name}
              {stay.rating && <span className="ml-2 text-iwb-charcoal/60">{stay.rating}★</span>}
              {stay.recommendedLabel && <span className="ml-2 text-iwb-charcoal/50">{stay.recommendedLabel}</span>}
            </li>
          ))}
        </LibrarySection>

        <LibrarySection title={t.transfers}>
          {transfers.map((transfer) => (
            <li key={transfer.id} className="py-1">
              {transfer.name}
            </li>
          ))}
        </LibrarySection>

        <LibrarySection title={t.recommendations}>
          {recommendations.slice(0, 50).map((place) => (
            <li key={place.id} className="py-1">
              {place.name}
              {place.neighborhood && <span className="ml-2 text-iwb-charcoal/50">{place.neighborhood}</span>}
            </li>
          ))}
        </LibrarySection>
      </aside>
    </main>
  )
}

function EnquiryCard({ enquiry }: { enquiry: Enquiry }) {
  const t = strings().build.start
  const facts: Array<[string, string | null]> = [
    [t.citiesRequested, enquiry.citiesRequested],
    [t.travelDates, enquiry.travelDates],
    [t.occasion, enquiry.specialOccasion],
    [t.state, enquiry.state],
    [t.budget, enquiry.budget],
  ]
  const shown = facts.filter(([, value]) => value)
  const empty = shown.length === 0 && !enquiry.enquiryNote && !enquiry.description && enquiry.answers.length === 0

  return (
    <section className="iwb-card self-start">
      <h2 className="font-display text-lg text-iwb-green">{t.enquiryTitle}</h2>
      {empty && <p className="mt-2 text-sm text-iwb-charcoal/70">{t.noEnquiry}</p>}
      {shown.length > 0 && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {shown.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-iwb-charcoal/70">{label}</dt>
              <dd className="whitespace-pre-line text-iwb-charcoal">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {enquiry.enquiryNote && <Note title={t.enquiryNote} text={enquiry.enquiryNote} />}
      {enquiry.description && <Note title={t.description} text={enquiry.description} />}
      {enquiry.answers.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.answersTitle}</h3>
          <dl className="mt-2 space-y-2 text-sm">
            {enquiry.answers.map((row, index) => (
              <div key={index}>
                <dt className="text-iwb-charcoal/70">{row.question}</dt>
                <dd className="whitespace-pre-line">{row.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  )
}

function Note({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{title}</h3>
      <p className="mt-1 whitespace-pre-line text-sm">{text}</p>
    </div>
  )
}

function LibrarySection({ title, children }: { title: string; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children : [children]
  return (
    <div className="mt-6">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{title}</h3>
      <ul className="mt-1 text-sm">
        {items.length > 0 ? items : <li className="py-1 text-iwb-charcoal/50">—</li>}
      </ul>
    </div>
  )
}
