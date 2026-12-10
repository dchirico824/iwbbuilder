import { getSession } from '@/lib/auth/session'
import { soqlString } from '@/lib/salesforce/client'

export const dynamic = 'force-dynamic'

/** Image types we serve; anything else (a PDF uploaded as a "photo") is refused. */
const IMAGE_TYPES: Record<string, string> = {
  JPG: 'image/jpeg',
  JPEG: 'image/jpeg',
  PNG: 'image/png',
  GIF: 'image/gif',
  WEBP: 'image/webp',
}

/**
 * Line photos (Sugati's Supplier Booking Images) are Salesforce Files, which a browser cannot
 * load without a Salesforce login. This streams one file as the signed-in user, so their
 * sharing applies, and lets the browser cache it privately for a day. Salesforce sends file
 * bytes as octet-stream, so the type comes from the ContentVersion's FileType.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^068[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(id)) return new Response('Not found', { status: 404 })
  const session = await getSession()
  const [version] = await session.sf.soql<{ FileType: string | null }>(
    `SELECT FileType FROM ContentVersion WHERE Id = ${soqlString(id)}`,
  )
  const type = IMAGE_TYPES[(version?.FileType ?? '').toUpperCase()]
  if (!type) return new Response('Not an image', { status: version ? 415 : 404 })
  const upstream = await session.sf.fileData?.(id)
  if (!upstream || !upstream.ok || !upstream.body) return new Response('Not found', { status: 404 })
  return new Response(upstream.body, {
    headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  })
}
