import { getSession } from '@/lib/auth/session'
import { contentDisposition, servedAs } from '@/lib/booking-files'
import { fileOnBooking } from '@/lib/salesforce/booking-files'

export const dynamic = 'force-dynamic'

const BOOKING_ID = /^a[a-zA-Z0-9]{14}(?:[a-zA-Z0-9]{3})?$/
const VERSION_ID = /^068[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/

/**
 * Download a booking's file through the app (a browser cannot fetch a Salesforce File without a
 * Salesforce login). Streamed as the signed-in user, and only if the file is on that booking.
 * PDFs and images open in the browser; anything else downloads (lib/booking-files.ts).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ bookingId: string; versionId: string }> }) {
  const { bookingId, versionId } = await params
  if (!BOOKING_ID.test(bookingId) || !VERSION_ID.test(versionId)) return new Response('Not found', { status: 404 })
  const session = await getSession()
  const file = await fileOnBooking(session.sf, bookingId, versionId)
  if (!file) return new Response('Not found', { status: 404 })
  const upstream = await session.sf.fileData?.(versionId)
  if (!upstream || !upstream.ok || !upstream.body) return new Response('Not found', { status: 404 })
  const { contentType, inline } = servedAs(file.extension)
  const name = file.extension ? `${file.title}.${file.extension}` : file.title
  return new Response(upstream.body, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': contentDisposition(name, inline),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
