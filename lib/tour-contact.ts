/**
 * The "Insert into client text" helper for tours (meeting notes, Dec 10). Contact and tip are
 * client-facing, so they go in the Client text, worded the way IWB's itineraries already are:
 * "Meeting point: your hotel. Guide: Federica (WhatsApp +39 349 774 9484). Suggested tip: €10 per person."
 */
export interface TourContact {
  meetingPoint: string
  guide: string
  phone: string
  tip: string
}

const sentence = (text: string) => {
  const clean = text.trim().replace(/[.\s]+$/, '')
  return clean ? `${clean}.` : ''
}

export function tourContactText(contact: TourContact): string {
  const parts: string[] = []
  if (contact.meetingPoint.trim()) parts.push(`Meeting point: ${sentence(contact.meetingPoint)}`)
  const guide = contact.guide.trim()
  const phone = contact.phone.trim()
  if (guide && phone) parts.push(`Guide: ${guide} (WhatsApp ${phone}).`)
  else if (guide) parts.push(`Guide: ${sentence(guide)}`)
  else if (phone) parts.push(`Contact: WhatsApp ${phone}.`)
  if (contact.tip.trim()) parts.push(`Suggested tip: ${sentence(contact.tip)}`)
  return parts.join(' ')
}

/** Add the block as its own paragraph at the end of the client text. */
export function appendParagraph(text: string, paragraph: string): string {
  if (!paragraph) return text
  return text.trim() ? `${text.trimEnd()}\n\n${paragraph}` : paragraph
}
// The sentences tourContactText writes. "St. Mark's" keeps its full stop inside a meeting point.
const CONTACT_SENTENCES = [
  /Meeting point:\s*(?:\bSt\.\s|[^.<])*\.?\s*/gi,
  /Guide:\s*[^().<]*(?:\([^)<]*\))?\.?\s*/gi,
  /Contact: WhatsApp\s*[^.<]*\.?\s*/gi,
]
const STARTS_WITH_CONTACT = /^\s*(?:Meeting point:|Guide:|Contact: WhatsApp)/i

/**
 * The client text without the meeting point / guide / WhatsApp sentences that Build's "Insert
 * into client text" wrote (team notes, Dec 15 2026: once the booker saves the confirmed details,
 * the client itinerary showed them twice, the old ones in the text and the new ones under "Your
 * details"). Only a paragraph that starts with one of those labels is touched; anything else in it
 * ("Suggested tip: …", "Entrance tickets included.") stays, and an emptied paragraph goes. Null
 * when there was nothing to take out.
 */
export function withoutContactSentences(html: string | null): string | null {
  if (!html) return null
  let changed = false
  const out = html.replace(/<p(\s[^>]*)?>([\s\S]*?)<\/p>/gi, (whole, attrs: string | undefined, inner: string) => {
    if (!STARTS_WITH_CONTACT.test(inner)) return whole
    const rest = CONTACT_SENTENCES.reduce((text, pattern) => text.replace(pattern, ''), inner).trim()
    changed = true
    return rest && rest !== '<br>' ? `<p${attrs ?? ''}>${rest}</p>` : ''
  })
  return changed ? out : null
}

/** Placeholders like "[number]" or "[to be confirmed]" left in client text (team notes, Dec 15 2026). */
export function placeholdersIn(text: string | null): string[] {
  return [...new Set((text ?? '').match(/\[[^\]\n]{1,40}\]/g) ?? [])]
}
