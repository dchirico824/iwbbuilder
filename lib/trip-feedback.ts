/**
 * "Tell the AI what went wrong" (Derek, Dec 17 2026): the builder writes what is wrong with a
 * trip ("Day 2 dinner pulled Vogelino with 3 options; it should be the reservation at …"), the AI
 * proposes line changes and a lesson for future plans, and the builder applies them. Pure parts.
 */

export interface FeedbackLine {
  id: string
  day: number | null
  type: string
  title: string | null
  supplier: string | null
  place: string | null
  time: string | null
  text: string | null
  /** Shown only in the client's Recommendations, not on a day. */
  recommendationsOnly: boolean
  option: number | null
}

export type FeedbackChange =
  | { action: 'update'; lineId: string; title: string | null; clientText: string | null; time: string | null; why: string }
  | { action: 'remove'; lineId: string; why: string }
  | { action: 'move'; lineId: string; day: number; why: string }

export interface FeedbackProposal {
  reply: string
  changes: FeedbackChange[]
  lessons: string[]
}

export const FEEDBACK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'changes', 'lessons'],
  properties: {
    reply: { type: 'string', description: 'One or two sentences to the builder: what went wrong and what you will change.' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['action', 'lineId', 'title', 'clientText', 'time', 'day', 'why'],
        properties: {
          action: { type: 'string', enum: ['update', 'remove', 'move'] },
          lineId: { type: 'string' },
          title: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          clientText: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          time: { anyOf: [{ type: 'string', description: 'HH:mm' }, { type: 'null' }] },
          day: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
          why: { type: 'string' },
        },
      },
    },
    lessons: { type: 'array', items: { type: 'string', description: 'A general rule for future trips, one sentence.' } },
  },
} as const

export const FEEDBACK_SYSTEM = [
  'You fix an Italy With Bella trip in Salesforce from the trip builder\'s feedback. You see every line of the trip, including lines that show only in the client\'s Recommendations and client options (option 2, 3…) that the Build tab groups under one row.',
  'Propose only the changes the feedback asks for or that are clearly the same mistake elsewhere on the trip: update a line\'s title, client text or time; remove a line that should not be there; move a line to another day. Never invent suppliers or places; if the fix needs a different supplier or library item, say so in reply and leave it to the builder.',
  'Client text: warm, plain, 1–3 sentences, no [brackets], no TBD, no prices.',
  'lessons: what the planner should do differently on future trips, as general rules ("Put the general aperitivo line on the first day in each city"), not facts about this client. Empty when the mistake was one-off.',
  'reply: speak to the builder directly and briefly.',
].join('\n')

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function feedbackPrompt(trip: string, lines: readonly FeedbackLine[], feedback: string): string {
  const rows = lines.map((l) =>
    [
      `[${l.id}]`,
      `day ${l.day ?? '?'}`,
      l.type,
      l.title ? `"${l.title}"` : null,
      l.supplier ? `supplier ${l.supplier}` : null,
      l.place ? `place ${l.place}` : null,
      l.time ? `at ${l.time}` : null,
      l.option && l.option > 1 ? `client option ${l.option}` : null,
      l.recommendationsOnly ? 'Recommendations only' : null,
      l.text ? `text: ${l.text.slice(0, 300)}` : 'no client text',
    ]
      .filter(Boolean)
      .join(' | '),
  )
  return [`Trip: ${trip}`, '', '<lines>', ...rows, '</lines>', '', '<builder_feedback>', feedback, '</builder_feedback>'].join('\n')
}

/** Read the AI's proposal: only lines on this trip, only allowed actions, clean values. */
export function parseProposal(raw: unknown, lineIds: ReadonlySet<string>, maxDay: number): FeedbackProposal {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const changes: FeedbackChange[] = []
  for (const c of Array.isArray(r.changes) ? r.changes.slice(0, 40) : []) {
    const lineId = str(c?.lineId, 18)
    if (!lineId || !lineIds.has(lineId)) continue
    const why = str(c.why, 300) ?? ''
    if (c.action === 'remove') changes.push({ action: 'remove', lineId, why })
    else if (c.action === 'move' && Number.isInteger(c.day) && c.day >= 1 && c.day <= maxDay) changes.push({ action: 'move', lineId, day: c.day, why })
    else if (c.action === 'update') {
      const title = str(c.title, 255)
      const clientText = str(c.clientText, 3000)
      const time = typeof c.time === 'string' && TIME.test(c.time) ? c.time : null
      if (clientText && /\[|\bTBD\b/.test(clientText)) continue
      if (title || clientText || time) changes.push({ action: 'update', lineId, title, clientText, time, why })
    }
  }
  return {
    reply: str(r.reply, 600) ?? '',
    changes,
    lessons: (Array.isArray(r.lessons) ? r.lessons : []).map((l) => str(l, 400)).filter((l): l is string => Boolean(l)).slice(0, 5),
  }
}
