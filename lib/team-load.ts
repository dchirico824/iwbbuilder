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

/** Someone a line can be reassigned to. */
export interface BookerOption {
  userId: string
  name: string
}

/**
 * Who a liaison can reassign to: the active bookers who map to a user, then the fallback booker
 * (IWB_Setting Lane_Fallback_Booker) if not already listed. Inactive bookers are left out.
 */
export function bookerOptions(bookers: readonly BookerRow[], fallback: BookerOption | null): BookerOption[] {
  const options = bookers
    .filter((b) => b.active && b.userId)
    .map((b) => ({ userId: b.userId as string, name: b.name }))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (fallback && !options.some((o) => o.userId === fallback.userId)) options.push(fallback)
  return options
}

/** One booker's open lines on one trip, for "move a trip's lines to someone else". */
export interface OpenTripLoad {
  userId: string
  tripId: string
  tripName: string
  open: number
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
