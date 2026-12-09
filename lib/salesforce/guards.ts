/**
 * Write guards shared by every module that touches Salesforce.
 *
 * Lifted out of build-save.ts so the Build tab and the task app share one definition of
 * "price-shaped" rather than drifting apart. Phase 0 established why this matters: a cost
 * written through the API leaves every total at zero, because the per-traveller Individual
 * Booking Detail records that carry the money are only created by Sugati's own planner save
 * path. A price written here would look saved and be worth nothing.
 */

/** Objects that hold money. Nothing in this app writes them. */
export const FORBIDDEN_OBJECTS = [
  'sugati__Supplier_Cost__c',
  'sugati__Individual_Booking_Detail__c',
  'sugati__Supplier_Cost_Payment__c',
  'sugati__Price_Breakdown__c',
] as const

/** Field prefixes that carry money or roll up to it. */
export const FORBIDDEN_FIELD_PREFIXES = [
  'sugati__SC_',
  'sugati__S_SC_',
  'sugati__S_SB_Total_',
  'sugati__SB_Total_Margin',
  'sugati__SB_Cost',
  'sugati__SB_Sell',
  'sugati__SB_Marked_Up_Cost',
  'sugati__SB_Option_Price',
  'sugati__S_SB_Selling_Price',
  'sugati__SB_Selling_Price',
] as const

export class PriceWriteAttemptedError extends Error {
  constructor(fields: string[]) {
    super(
      `Tried to write pricing fields: ${fields.join(', ')}. Pricing stays in Sugati (decision #6); see docs/phase0-findings.md.`,
    )
    this.name = 'PriceWriteAttemptedError'
  }
}

/** Throws if a payload contains anything price-shaped. Called on every write. */
export function assertNoPriceFields(fields: Record<string, unknown>): void {
  const offenders = Object.keys(fields).filter((key) =>
    FORBIDDEN_FIELD_PREFIXES.some((prefix) => key.startsWith(prefix)),
  )
  if (offenders.length > 0) throw new PriceWriteAttemptedError(offenders)
}

/**
 * The due date belongs to Salesforce, not the app.
 *
 * `IWB_Booking_Stage_Due_Date` computes `Booking_Action_By__c` from the stage on every
 * stage change (docs/spec-tasks.md section A), and decision #4 says business rules live in
 * Salesforce. If the app wrote the date too, the two would race and the Flow would win on
 * the next stage change anyway — leaving a value nobody can explain.
 */
export class DueDateWriteAttemptedError extends Error {
  constructor() {
    super(
      'Tried to write Booking_Action_By__c. The due date is owned by the IWB - Booking Stage Due Date Flow (decision #4).',
    )
    this.name = 'DueDateWriteAttemptedError'
  }
}

export function assertNoDueDateWrite(fields: Record<string, unknown>): void {
  if ('Booking_Action_By__c' in fields) throw new DueDateWriteAttemptedError()
}
