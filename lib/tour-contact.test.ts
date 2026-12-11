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