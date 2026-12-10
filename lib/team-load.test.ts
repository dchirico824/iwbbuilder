import { describe, expect, it } from 'vitest'

import { teamLoad } from './team-load'

describe('teamLoad', () => {
  it('shows open bookings against capacity, the fullest first, and flags anyone over', () => {
    const rows = teamLoad(
      [
        { name: 'Giulia', userId: 'U1', active: true, capacity: 40 },
        { name: 'Lorenzo', userId: 'U2', active: true, capacity: 40 },
        { name: 'Valentina', userId: 'U3', active: false, capacity: 40 },
        { name: 'Nobody', userId: null, active: true, capacity: 40 },
      ],
      { U1: 12, U2: 45, U3: 3 },
    )
    expect(rows.map((row) => row.name)).toEqual(['Lorenzo', 'Giulia', 'Nobody', 'Valentina'])
    expect(rows[0]).toMatchObject({ open: 45, room: -5, over: true })
    expect(rows[1]).toMatchObject({ open: 12, room: 28, over: false })
    expect(rows[2].open).toBe(0)
  })
})
