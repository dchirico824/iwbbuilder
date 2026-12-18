import Link from 'next/link'
import { getSession } from '@/lib/auth/session'
import { loadPreviewLines } from '@/lib/salesforce/day-lines'
import { getTripHeader, listTravellers } from '@/lib/salesforce/trip'
import { buildPreview, buildRecommendations, glanceRows, safeHtml, type PreviewItem } from '@/lib/preview'
import { getStrings } from '@/lib/i18n/server'
import { draftTripSummary, saveDraft } from '@/lib/salesforce/trip-summary'
import { SummaryPanel } from './summary-panel'
import { GlancePanel } from './glance-panel'
import { TripFeedback } from '@/components/trip-feedback'
import { lineLabel } from '@/lib/day-view'

export const dynamic = 'force-dynamic'

/**
 * Client preview (step 5) — the Journey-style view the team used to get from Travefy.
 *
 * Read-only: it shows only lines with Show in Itinerary on, as the client view does: day by
 * day, plus a Recommendations section for those with Hide In Itinerary Day By Day on (every
 * city's places, parked on day 1 by the templates). Writes nothing, except "Write trip summary"
 * (the journey summary, lib/trip-summary.ts), which trip builders press on purpose, and a line's
 * At a glance text edited in the At a glance list. Alternatives are named, never
 * priced (decision 16).
 *
 * The itinerary title can be stale after a date change — phase 0 found that
 * IWB_Row_Text_Defaults sets it once on insert. That is a Flow fix, not one here; this page
 * shows what the client would see.
 */
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const all = await getStrings()
  const t = all.preview
  const session = await getSession()
  const { id } = await params
  const [trip, travellers, lines] = await Promise.all([
    getTripHeader(session.sf, id),
    listTravellers(session.sf, id),
    loadPreviewLines(session.sf, id),
  ])
  let summary = await draftTripSummary(session.sf, id, { departureDate: trip?.departureDate ?? null, lines }).catch((error) => {
    console.error('trip summary draft failed', error)
    return null
  })
  // Keep the client's summary in step with the trip: a builder opening Preview writes it, unless
  // someone edited it by hand (then the panel below offers to replace it). One update, no reads.
  if (summary && session.can.build && summary.state !== 'edited' && !summary.upToDate && summary.html && summary.configId) {
    const draft = summary
    summary = await saveDraft(session.sf, draft)
      .then((saved) => saved.draft)
      .catch((error) => {
        console.error('trip summary not written', error)
        return draft
      })
  }
  const days = buildPreview(lines)
  const recommendations = buildRecommendations(lines)
  const names = travellers.map((p) => p.firstName || p.fullName).filter(Boolean)

  return (
    <main className="mx-auto max-w-3xl px-6 pb-16">
      <section className="mt-6 overflow-hidden rounded-3xl bg-iwb-green px-8 py-10 text-iwb-canvas">
        <p className="font-serif text-xs uppercase tracking-[0.3em] text-iwb-apricot">{t.eyebrow}</p>
        <h1 className="mt-3 font-display text-3xl leading-tight">{trip?.name ?? ''}</h1>
        <p className="mt-3 text-sm text-iwb-canvas/80">
          {[
            names.length > 0 ? names.join(', ') : trip?.pax ? t.travellers(trip.pax) : null,
            trip?.departureDate &&
              (trip.returnDate ? `${formatDate(trip.departureDate)} – ${formatDate(trip.returnDate)}` : formatDate(trip.departureDate)),
            trip?.nights ? all.trip.nights(trip.nights) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="mt-4 text-xs text-iwb-canvas/60">{t.readOnly}</p>
        {/* Beta magazine-style itinerary (Peter, Dec 18 2026), beside Sugati's, which stays the client's. */}
        <Link
          href={`/itinerary-beta/${id}` as never}
          className="mt-4 inline-flex items-center rounded-full bg-iwb-apricot px-4 py-2 font-sans text-sm font-bold text-iwb-green hover:bg-iwb-canvas"
        >
          {t.betaLink} →
        </Link>
      </section>

      {summary && (
        <SummaryPanel
          tripId={id}
          html={summary.html}
          current={summary.current}
          state={summary.state}
          upToDate={summary.upToDate}
          hasConfig={Boolean(summary.configId)}
          canWrite={session.can.build}
        />
      )}

      {session.can.build && (
        <div className="mt-6">
          <TripFeedback tripId={id} lineNames={Object.fromEntries(lines.map((l) => [l.id, `Day ${l.day ?? '?'}: ${lineLabel(l)}`]))} />
        </div>
      )}

      <GlancePanel tripId={id} rows={glanceRows(lines)} canWrite={session.can.build} />

      {days.map((day) => (
        <section key={day.day} className="mt-8 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-5">
          <div className="pt-1 text-right">
            <div className="font-display text-sm text-iwb-apricot">{all.build.day(day.day)}</div>
            {day.date && <div className="mt-1 text-xs text-iwb-charcoal/70">{formatDate(day.date)}</div>}
          </div>
          <div className="space-y-3 border-l border-iwb-sand pl-5">
            {day.title && <h2 className="font-display text-lg text-iwb-green">{day.title}</h2>}
            {day.items.map((item, index) => (
              <Item key={index} item={item} editHref={item.lineId ? `/trips/${id}/build?day=${day.day}&line=${item.lineId}` : null} />
            ))}
          </div>
        </section>
      ))}

      {days.length === 0 && (
        <section className="mt-8 rounded-3xl border border-dashed border-iwb-sand bg-white px-6 py-8 text-center">
          <h2 className="font-display text-lg text-iwb-green">{t.emptyTitle}</h2>
          <p className="mt-2 text-sm text-iwb-charcoal/70">
            {recommendations.length > 0 ? t.emptyOnlyRecommendations : t.emptyHint}
          </p>
        </section>
      )}

      {recommendations.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-xl text-iwb-green">{t.recommendationsTitle}</h2>
          <p className="mt-1 text-sm text-iwb-charcoal/70">{t.recommendationsHint}</p>
          <div className="mt-4 space-y-3">
            {recommendations.map((group, index) => (
              <article key={index} className="rounded-2xl bg-iwb-canvas px-5 py-4">
                <h3 className="font-display text-sm text-iwb-green">
                  {[group.city, group.topic ?? t.moreIdeas].filter(Boolean).join(' → ')}
                </h3>
                <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {group.places.map((place, i) => (
                    <li key={i}>
                      {place.name}
                      {place.neighborhood && <span className="text-iwb-charcoal/60"> · {place.neighborhood}</span>}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}

/** "15:00–16:00" → "3:00–4:00 pm" (one am/pm when both share it), as the client reads times. */
function clockRange(range: string): string {
  const parts = range.split('–').map((hhmm) => {
    const [h, m] = hhmm.split(':').map(Number)
    return { text: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, half: h < 12 ? 'am' : 'pm' }
  })
  if (parts.length === 2 && parts[0].half === parts[1].half) return `${parts[0].text}–${parts[1].text} ${parts[1].half}`
  return parts.map((p) => `${p.text} ${p.half}`).join('–')
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

/** Staff-only shortcut from a Preview item to the same item in Build, its panel open. */
async function EditLink({ href }: { href: string | null }) {
  if (!href) return null
  return (
    <Link
      href={href as never}
      className="float-right ml-3 rounded-full border border-iwb-sand bg-white px-2.5 py-0.5 font-sans text-xs text-iwb-green hover:border-iwb-apricot"
    >
      ✎ {(await getStrings()).preview.editInBuild}
    </Link>
  )
}

async function Item({ item, editHref = null }: { item: PreviewItem; editHref?: string | null }) {
  const t = (await getStrings()).preview
  if (item.type === 'ideas') {
    return (
      <article className="rounded-2xl bg-iwb-canvas px-5 py-4">
        <EditLink href={editHref} />
        <h3 className="font-display text-sm text-iwb-green">{t.ideas(item.kind, item.city)}</h3>
        <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {item.places.map((place, index) => (
            <li key={index}>
              {place.mapUrl ? (
                <a href={place.mapUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-iwb-sand underline-offset-2 hover:text-iwb-apricot">
                  {place.name}
                </a>
              ) : (
                place.name
              )}
              {place.neighborhood && <span className="text-iwb-charcoal/60"> · {place.neighborhood}</span>}
            </li>
          ))}
        </ul>
      </article>
    )
  }
  return (
    <article className="rounded-2xl border border-iwb-sand bg-white px-5 py-4">
      {item.type === 'main' && item.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- proxied Salesforce File (Sugati's own line image)
        <img src={item.imageUrl} alt="" loading="lazy" className="mb-3 h-48 w-full rounded-xl object-cover" />
      )}
      <h3 className="font-display text-base text-iwb-green">
        <EditLink href={editHref} />
        {item.title}
        {item.time && <span className="ml-2 font-sans text-sm text-iwb-charcoal/70">{clockRange(item.time)}</span>}
      </h3>
      {/* Itinerary copy is HTML (the IWB team's, or the app's own escaped text), sanitised. */}
      {item.html && (
        <div className="mt-2 space-y-2 text-sm text-iwb-charcoal/90" dangerouslySetInnerHTML={{ __html: safeHtml(item.html) }} />
      )}
      {item.type === 'main' && item.alternatives.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-iwb-sand pt-3 text-sm">
          {item.alternatives.map((name, index) => (
            <li key={index}>
              <span className="mr-2 rounded-full bg-iwb-sand px-2 py-0.5 text-[11px] uppercase tracking-wide text-iwb-charcoal">
                {t.alternative}
              </span>
              {name}
            </li>
          ))}
        </ul>
      )}
      {item.type === 'main' && item.mapUrl && (
        <a
          href={item.mapUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-sm text-iwb-green underline underline-offset-2 hover:text-iwb-apricot"
        >
          <span aria-hidden>📍</span>
          {(await getStrings()).dayView.panel.openMap}
        </a>
      )}
    </article>
  )
}
