/**
 * The booking team's load, for Marianne and Sam (roles that can reassign): each booker's open
 * bookings against their capacity (IWB_Booker__mdt), who is over, and what fell to the fallback.
 * Display only: IWBBookingWork in Salesforce does the assigning. Pure, so it is unit-tested.
 */

/** Open bookings, the same stages IWBBookingWork counts. */
export const OPEN_BOOKING_STAGES = [
  'Book',
  'Pay Deposit',
  'Complete Payment',
  'Confirm',
  'Final Details',
  'Waiting on Client',
  'Waiting on Partner',
  'On Hold',
  'Modify',
] as const

export interface BookerRow {
  name: string
  userId: string | null
  active: boolean
  capacity: number
}

export interface TeamLoadRow extends BookerRow {
  open: number
  /** capacity − open; negative when over. */
  room: number
  over: boolean
}

export function teamLoad(bookers: readonly BookerRow[], openByUser: Readonly<Record<string, number>>): TeamLoadRow[] {
  return bookers
    .map((booker) => {
      const open = booker.userId ? (openByUser[booker.userId] ?? 0) : 0
      return { ...booker, open, room: booker.capacity - open, over: open > booker.capacity }
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || a.room - b.room || a.name.localeCompare(b.name))
}
