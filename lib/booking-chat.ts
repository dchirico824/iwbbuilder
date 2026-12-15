/**
 * The conversation on a booking (Peter, Dec 15 2026): the Italian team and the trip builder talk
 * about a booking item in the task drawer. Messages are Chatter posts on the Supplier Booking
 * (feed tracking is on there), so they stay with the booking as Chatter did; each new message
 * pings the other side in Slack with a link back to the task. Pure, so it is unit-tested.
 */

export interface ChatMessage {
  id: string
  authorId: string
  authorName: string
  /** ISO date-time. */
  createdAt: string
  text: string
}

export interface ChatPeople {
  /** Who wrote the message. */
  posterId: string
  /** The booker on the line (Booking_Assignee__c). */
  assigneeId: string | null
  /** The trip builder: the trip's owner. */
  tripOwnerId: string | null
}

/**
 * Who gets the Slack ping: the trip builder when the booker writes, the booker when anyone else
 * does (the builder, or a liaison), and nobody when the other side is the poster or missing.
 */
export function chatRecipient({ posterId, assigneeId, tripOwnerId }: ChatPeople): string | null {
  const same = (a: string | null, b: string | null) => Boolean(a && b && a.slice(0, 15) === b.slice(0, 15))
  const to = same(posterId, assigneeId) ? tripOwnerId : (assigneeId ?? tripOwnerId)
  return to && !same(to, posterId) ? to : null
}

/** The Slack message: who, which booking, the message, and a link to the task. */
export function slackPing(input: { from: string; client: string | null; line: string; serviceDate: string | null; text: string; url: string }): string {
  const about = [input.client, input.line, input.serviceDate].filter(Boolean).join(' · ')
  const quoted = input.text
    .trim()
    .split('\n')
    .map((row) => `> ${escapeSlack(row)}`)
    .join('\n')
  return `*${escapeSlack(input.from)}* wrote about *${escapeSlack(about)}*:\n${quoted}\n<${input.url}|Open the task to reply>`
}

/** Slack's three control characters. */
function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** A Chatter post's body (rich text for posts made in Salesforce) as plain text. */
export function chatterText(body: string | null): string {
  return (body ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}
