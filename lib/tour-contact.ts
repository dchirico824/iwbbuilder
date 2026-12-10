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