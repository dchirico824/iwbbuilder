/**
 * A line's internal notes: Sugati's Notes field (sugati__SB_Notes__c), the "Notes" column of the
 * Trip Planning table. Staff only: never part of the client's itinerary or the Preview.
 *
 * Notes belong to each Sugati line, as in the planner. A row with several lines (a stay and its
 * client options, a day's lunch places) has one note per line.
 */

/** Sugati's Notes is a long text area of 32,768 characters. */
export const NOTES_MAX = 32768

export interface NoteChange {
  lineId: string
  notes: string | null
}

/** Trailing blanks dropped; an empty note is saved as no note. */
export function cleanNote(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\s+$/, '')
  return text.trim() === '' ? null : text
}

/** The lines whose note was edited, with the value to save. */
export function noteChanges(
  lines: ReadonlyArray<{ id: string; notes: string | null }>,
  edited: Readonly<Record<string, string>>,
): NoteChange[] {
  const changes: NoteChange[] = []
  for (const line of lines) {
    if (!(line.id in edited)) continue
    const next = cleanNote(edited[line.id])
    if (next !== cleanNote(line.notes)) changes.push({ lineId: line.id, notes: next })
  }
  return changes
}

/** The note shown under a row: the first line's note that has one, on one line. */
export function rowNote(lines: ReadonlyArray<{ notes: string | null }>): string | null {
  const note = lines.map((line) => cleanNote(line.notes)).find(Boolean)
  return note ? note.replace(/\s+/g, ' ').trim() : null
}
