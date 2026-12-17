import { getEnv } from '@/lib/env'
import { splitParked } from '@/lib/city-recommendations'
import { getSfSession } from '@/lib/salesforce/jwt'
import { getSession } from '@/lib/auth/session'
import { listCities } from '@/lib/salesforce/library'
import { listLiveTemplates } from '@/lib/salesforce/templates'
import { getTripHeader } from '@/lib/salesforce/trip'
import { loadEnquiry, type Enquiry } from '@/lib/salesforce/enquiry'
import { getStrings } from '@/lib/i18n/server'
import { callsForTrip, callSummary, ownCalls, usedCalls } from '@/lib/call-queue'
import { recentCalls } from '@/lib/fathom-calls'
import { tripClientEmail } from '@/lib/salesforce/call-draft'
import { StartPanel } from './start-panel'
import { DayView } from './day-view'
import { hasGlutenFree, lineLabel } from '@/lib/day-view'
import { TripFeedback } from '@/components/trip-feedback'
import { loadDayLines } from '@/lib/salesforce/day-lines'
import { rollUpTravelerFlags } from '@/lib/traveler-flags'
import { loadTravelerFlagConfig, loadTravelersForFlags } from '@/lib/salesforce/traveler-flags'

export const dynamic = 'force-dynamic'

export default async function BuildPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  /** From Preview's "Edit in Build": open this day, with this line's panel. */
  searchParams: Promise<{ day?: string; line?: string }>
}) {
  const session = await getSession()
  const { id } = await params
  const { day: dayParam, line: lineParam } = await searchParams

  const client = session.sf
  const [lines, cities] = await Promise.all([loadDayLines(client, id), listCities(client)])

  // An empty trip starts from a template (step 1). Only builders can lay one out.
  if (lines.length === 0 && session.can.build) {
    const [trip, templates, enquiry, recorded, clientEmail, used] = await Promise.all([
      getTripHeader(client, id),
      listLiveTemplates(client),
      loadEnquiry(client, id),
      recentCalls({ kv: getEnv().SF_TOKENS, apiKey: getEnv().FATHOM_API_KEY, companyDomain: getEnv().ALLOWED_EMAIL_DOMAIN }),
      tripClientEmail(client, id),
      usedCalls(getEnv().SF_TOKENS),
    ])
    // Recent Fathom calls to build from: this trip's client's, then mine; the team's only through "Find a call".
    const calls = ownCalls(callsForTrip(recorded, { id, clientEmail }, session.salesforceUsername, 10, used)).map((call) => callSummary(call, session.salesforceUsername))
    return (
      <main className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <EnquiryCard enquiry={enquiry} />
        <StartPanel
          tripId={id}
          departureDate={trip?.departureDate ?? null}
          templates={templates}
          cities={cities}
          calls={calls}
        />
      </main>
    )
  }

  // Lines exist: the day view (step 2). Gluten-free and the call notes feed its checks.
  const [trip, enquiry, flagConfig, people] = await Promise.all([
    getTripHeader(client, id),
    loadEnquiry(client, id),
    loadTravelerFlagConfig(client),
    loadTravelersForFlags(client, id),
  ])
  const flags = rollUpTravelerFlags(people.travelers, people.trip, flagConfig)

  // Recommendations-section rows are not on a day: the day view leaves them out (lib/city-recommendations.ts).
  const { dayLines, parked } = splitParked(lines)
  return (
    <>
    <TripFeedback tripId={id} lineNames={Object.fromEntries(lines.map((l) => [l.id, `Day ${l.day ?? '?'}: ${lineLabel(l)}`]))} />
    <DayView
      tripId={id}
      lines={dayLines}
      parkedCount={parked.length}
      departureDate={trip?.departureDate ?? null}
      glutenFree={hasGlutenFree(flags)}
      travelerFlags={flags}
      salesforceUrl={(await getSfSession(getEnv(), session.salesforceUsername)).instanceUrl}
      initialDay={Number(dayParam) || undefined}
      initialLine={lineParam && /^[a-zA-Z0-9]{15,18}$/.test(lineParam) ? lineParam : undefined}
      cities={cities}
      callNotes={[enquiry.enquiryNote, enquiry.description].filter(Boolean).join('\n')}
      canClear={session.can.build && Boolean(trip?.name.startsWith('TEST-'))}
    />
    </>
  )
}
async function EnquiryCard({ enquiry }: { enquiry: Enquiry }) {
  const t = (await getStrings()).build.start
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
