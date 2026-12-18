import { getSession } from '@/lib/auth/session'
import { loadPreviewLines } from '@/lib/salesforce/day-lines'
import { getTripHeader, listTravellers } from '@/lib/salesforce/trip'
import { draftTripSummary } from '@/lib/salesforce/trip-summary'
import { soqlString } from '@/lib/salesforce/client'
import { buildMagazine } from '@/lib/magazine'
import { MagazineView } from './magazine-view'

export const dynamic = 'force-dynamic'

/**
 * Beta digital itinerary (Peter, Dec 18 2026): the trip as a travel magazine, with a Scroll |
 * Magazine (page-turn) switch. Read-only and beside Sugati's digital itinerary, which stays the
 * one clients get. Staff-only for now: it sits behind the app's sign-in like every other page.
 */
export default async function BetaItineraryPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  const { id } = await params
  const [trip, travellers, lines, owner] = await Promise.all([
    getTripHeader(session.sf, id),
    listTravellers(session.sf, id),
    loadPreviewLines(session.sf, id),
    session.sf
      .soql<{ Owner?: { FirstName?: string | null; Name?: string | null } | null }>(`SELECT Owner.FirstName, Owner.Name FROM Opportunity WHERE Id = ${soqlString(id)}`)
      .then((rows) => rows[0]?.Owner ?? null)
      .catch(() => null),
  ])
  // Read only: the summary the itinerary shows now (the Preview tab is where it is written).
  const summary = await draftTripSummary(session.sf, id, { departureDate: trip?.departureDate ?? null, lines }).catch(() => null)
  const mag = buildMagazine({
    trip,
    names: travellers.map((p) => p.firstName || p.fullName).filter((n): n is string => Boolean(n)),
    lines,
    summaryHtml: summary?.current || summary?.html || null,
    consultant: owner?.FirstName || owner?.Name || null,
  })

  return (
    <>
      {/* Editorial type for this page only; the app's brand fonts stay as they are elsewhere. */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..700;1,6..96,400..600&family=Source+Serif+4:ital,opsz,wght@0,8..60,300..600;1,8..60,300..500&family=Inter:wght@500;600;700&display=swap"
      />
      <MagazineView mag={mag} backHref={`/trips/${id}/preview`} />
    </>
  )
}
