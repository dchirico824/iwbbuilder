import { describe, expect, it } from 'vitest'

import { cleanNote, noteChanges, rowNote } from './line-notes'

describe('cleanNote', () => {
  it('drops trailing blanks and treats an empty note as none', () => {
    expect(cleanNote('Ask for a quiet room  \n')).toBe('Ask for a quiet room')
    expect(cleanNote('   \n ')).toBeNull()
    expect(cleanNote(null)).toBeNull()
  })

  it('keeps line breaks inside the note', () => {
    expect(cleanNote('Line one\nLine two')).toBe('Line one\nLine two')
  })
})

describe('noteChanges', () => {
  const lines = [
    { id: 'a', notes: 'Old' },
    { id: 'b', notes: null },
    { id: 'c', notes: 'Same' },
  ]

  it('returns only the lines whose note really changed', () => {
    expect(noteChanges(lines, { a: 'New', b: '', c: 'Same ' })).toEqual([{ lineId: 'a', notes: 'New' }])
  })

  it('clears a note emptied by the user', () => {
    expect(noteChanges(lines, { a: '  ' })).toEqual([{ lineId: 'a', notes: null }])
  })

  it('ignores lines that were not edited', () => {
    expect(noteChanges(lines, {})).toEqual([])
  })
})

describe('rowNote', () => {
  it('shows the first note of the row on one line', () => {
    expect(rowNote([{ notes: null }, { notes: 'Driver: Marco\nmeets at arrivals' }])).toBe('Driver: Marco meets at arrivals')
  })

  it('is empty when no line has a note', () => {
    expect(rowNote([{ notes: null }, { notes: ' ' }])).toBeNull()
  })
})
