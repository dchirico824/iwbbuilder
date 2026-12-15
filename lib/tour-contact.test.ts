import { describe, expect, it } from 'vitest'

import { appendParagraph, tourContactText } from './tour-contact'

describe('tour contact text', () => {
  it('words it like IWB itineraries', () => {
    expect(tourContactText({ meetingPoint: 'your hotel', guide: 'Federica', phone: '+39 349 774 9484', tip: '€10 per person' })).toBe(
      'Meeting point: your hotel. Guide: Federica (WhatsApp +39 349 774 9484). Suggested tip: €10 per person.',
    )
  })

  it('leaves out what is blank', () => {
    expect(tourContactText({ meetingPoint: '', guide: '', phone: '+39 339 332 3563', tip: '' })).toBe('Contact: WhatsApp +39 339 332 3563.')
    expect(tourContactText({ meetingPoint: 'Piazza delle Belle Arti.', guide: '', phone: '', tip: '' })).toBe('Meeting point: Piazza delle Belle Arti.')
    expect(tourContactText({ meetingPoint: ' ', guide: '', phone: '', tip: '' })).toBe('')
  })

  it('adds it as its own paragraph', () => {
    expect(appendParagraph('A walk.', 'Guide: Ana.')).toBe('A walk.\n\nGuide: Ana.')
    expect(appendParagraph('', 'Guide: Ana.')).toBe('Guide: Ana.')
    expect(appendParagraph('A walk.', '')).toBe('A walk.')
  })
})
describe('withoutContactSentences', () => {
  it("takes the builder's meeting point and guide out and keeps the rest", async () => {
    const { withoutContactSentences } = await import('./tour-contact')
    const html =
      '<p>For a first encounter with Venice, there is no finer introduction.</p>' +
      '<p>Meeting point: your hotel. Guide: Federica (WhatsApp +39 349 774 9484). Entrance tickets included.</p>'
    expect(withoutContactSentences(html)).toBe(
      '<p>For a first encounter with Venice, there is no finer introduction.</p><p>Entrance tickets included.</p>',
    )
  })
  it('drops an emptied paragraph, keeps the tip, and leaves other text alone', async () => {
    const { withoutContactSentences } = await import('./tour-contact')
    expect(withoutContactSentences('<p>Intro.</p><p>Meeting point: St. Mark\'s Square. Contact: WhatsApp +39 1.</p>')).toBe('<p>Intro.</p>')
    expect(withoutContactSentences('<p>Meeting point: Rialto. Suggested tip: €30 total.</p>')).toBe('<p>Suggested tip: €30 total.</p>')
    expect(withoutContactSentences('<p>Your guide will meet you. Meeting point: hotel.</p>')).toBeNull()
    expect(withoutContactSentences(null)).toBeNull()
  })
})

describe('placeholdersIn', () => {
  it('finds bracketed placeholders once each', async () => {
    const { placeholdersIn } = await import('./tour-contact')
    expect(placeholdersIn('Guide: Lucia · WhatsApp: [number]. Meeting point: [to be confirmed]. [number]')).toEqual(['[number]', '[to be confirmed]'])
    expect(placeholdersIn('No gaps here')).toEqual([])
  })
})
