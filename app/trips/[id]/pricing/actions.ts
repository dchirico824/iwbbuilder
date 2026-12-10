'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { CURRENCIES, type PriceEntry } from '@/lib/pricing'
import { loadTripPricing, savePrices } from '@/lib/salesforce/pricing'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export type SavePricesActionResult = { ok: true; saved: number; amount: number | null } | { ok: false; confirm?: boolean; error: string }

/** Save the edited prices of a trip (Pricing tab). Staff who can build and see pricing only. */
export async function savePricesAction(tripId: string, entries: PriceEntry[], confirmed: boolean): Promise<SavePricesActionResult> {
  try {
    const session = await getSession()
    if (!session.can.build || !session.can.seePricing) return { ok: false, error: 'Not allowed to price trips' }
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    const clean: PriceEntry[] = entries.map((entry) => {
      if (!SF_ID.test(entry.lineId) || (entry.costId !== null && !SF_ID.test(entry.costId))) throw new Error('invalid id')
      if (!(CURRENCIES as readonly string[]).includes(entry.currency)) throw new Error('invalid currency')
      return {
        lineId: entry.lineId,
        costId: entry.costId,
        unitCost: Number(entry.unitCost),
        quantity: Number(entry.quantity),
        markup: Number(entry.markup),
        currency: entry.currency,
      }
    })
    const result = await savePrices(session.sf, tripId, clean, Boolean(confirmed))
    if ('confirm' in result) return { ok: false, confirm: true, error: 'confirm' }
    // Sugati's new trip price, for the confirmation.
    const trip = await loadTripPricing(session.sf, tripId)
    revalidatePath(`/trips/${tripId}/pricing`)
    return { ok: true, saved: result.saved, amount: trip?.amount ?? null }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
