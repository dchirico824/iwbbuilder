/**
 * Company defaults from Derek's build standard (docs/build-standard.md, version 2026-12-14),
 * sections 3 (supplier mappings) and 6 (first-night dinners). Change these only with Derek's
 * approval, and update the standard in the same change.
 *
 * Names are the library's own (checked Dec 14 2026). A default is a preference, not proof the
 * supplier covers a service: an unmatched tour still gets "Supplier confirmation needed".
 */

import type { ExtraKind } from './call-extras'

export interface SupplierDefault {
  kind: ExtraKind
  /** The supplier's Name in Salesforce. */
  supplier: string
  /** Cities (Where to Go names) it covers; empty with `keyword` means anywhere. */
  cities: readonly string[]
  /** Only for services whose name contains this word (e.g. Pompeii). */
  keyword?: string
}

export const SUPPLIER_DEFAULTS: readonly SupplierDefault[] = [
  { kind: 'car', supplier: 'Stefano Rome Cabs', cities: ['Rome'] },
  { kind: 'tour', supplier: 'Eva Polino — Once in Rome', cities: ['Rome'] },
  { kind: 'car', supplier: 'Umberto DiMartino', cities: ['Naples', 'Amalfi Coast', 'Amalfi', 'Sorrento', 'Positano', 'Ravello', 'Praiano'] },
  { kind: 'tour', supplier: 'Morosofi Unusual Guided Tours', cities: [], keyword: 'pompeii' },
  { kind: 'tour', supplier: 'Elena Scheda', cities: ['Bologna'] },
  { kind: 'tour', supplier: 'Lucia Bondetti Tour Guide', cities: ['Venice'] },
  { kind: 'tour', supplier: 'Uncovered Sicily', cities: ['Sicily', 'Palermo', 'Taormina', 'Catania', 'Siracusa', 'Syracuse', 'Ortigia', 'Noto', 'Cefalù'] },
  { kind: 'rail', supplier: 'Trenitalia', cities: [] },
]

/** Section 6 standing defaults: city → the saved restaurant's name. */
export const FIRST_NIGHT_DINNER: Readonly<Record<string, string>> = {
  Rome: 'Evo Hosteria',
  Florence: 'Vini e Vecchi Sapori',
  Cortona: 'Osteria del Teatro: Cortona',
  Sorrento: 'Casa Tua',
}

const norm = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** The company default supplier for this kind of service in this city, if there is one. */
export function defaultSupplierFor(kind: ExtraKind, cityName: string, serviceName = ''): SupplierDefault | null {
  const city = norm(cityName)
  const service = norm(serviceName)
  return (
    SUPPLIER_DEFAULTS.find((entry) => entry.kind === kind && entry.keyword && service.includes(entry.keyword)) ??
    SUPPLIER_DEFAULTS.find((entry) => entry.kind === kind && !entry.keyword && (entry.cities.length === 0 || entry.cities.some((c) => norm(c) === city))) ??
    null
  )
}

/** "Dinner Reservations — Evo Hosteria" (section 6 title). */
export function dinnerTitle(restaurant: string): string {
  return `Dinner Reservations — ${restaurant}`
}
