import { describe, expect, it } from 'vitest'

import { bookerOptions, teamLoad } from './team-load'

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

describe('booker options for reassigning', () => {
  it('lists active bookers with a user, by name, then the fallback once', () => {
    const options = bookerOptions(
      [
        { name: 'Valentina', userId: 'v', active: true, capacity: 40 },
        { name: 'Daniela', userId: 'd', active: true, capacity: 40 },
        { name: 'Gino', userId: 'g', active: false, capacity: 40 },
        { name: 'No user', userId: null, active: true, capacity: 40 },
      ],
      { userId: 'm', name: 'Marianne' },
    )
    expect(options).toEqual([
      { userId: 'd', name: 'Daniela' },
      { userId: 'v', name: 'Valentina' },
      { userId: 'm', name: 'Marianne' },
    ])
    expect(bookerOptions([{ name: 'Daniela', userId: 'd', active: true, capacity: 1 }], { userId: 'd', name: 'Daniela' })).toHaveLength(1)
  })
})
