/**
 * The trip workflow, as Peter describes it (Dec 10 2026): "the trip builders will build the trip >
 * send Itinerary > once the itinerary is approved they will move to pricing > then pricing is sent
 * and when the customer approves the pricing/invoice and signs the contract it moves to the
 * checklist items and booking tasks". Display and gating only: Salesforce's StageName stays the
 * record (decision #4). Pure, so it is unit-tested and shared by the server and the browser.
 */

export const WORKFLOW_STEPS = ['build', 'itinerarySent', 'itineraryApproved', 'pricing', 'pricingSent', 'contractSigned', 'booking'] as const
export type WorkflowStep = (typeof WORKFLOW_STEPS)[number]

/** StageName → the step the trip has reached. Stages off the path (Deferred, lost…) have none. */
const STEP_BY_STAGE: Record<string, WorkflowStep> = {
  Enquiry: 'build',
  'Presentation Scheduled': 'build',
  'Qualified to buy (Deposit email sent)': 'build',
  'Decision maker bought in (Deposit paid)': 'build',
  'In Progress': 'build',
  'Itinerary Sent': 'itinerarySent',
  'Itinerary Approved': 'itineraryApproved',
  // Sugati sets Quote Pending itself when a trip gets its first cost: that is the Pricing step.
  'Quote Pending': 'pricing',
  'Pricing Sent': 'pricingSent',
  'Quoted to Client': 'pricingSent',
  'Contract Signed': 'contractSigned',
  Booked: 'booking',
  Tour: 'booking',
}

export function workflowStep(stage: string | null): WorkflowStep | null {
  return stage ? (STEP_BY_STAGE[stage] ?? null) : null
}

export const stepIndex = (step: WorkflowStep) => WORKFLOW_STEPS.indexOf(step)

/** Has the trip reached `step` (or gone past it)? */
export function reached(stage: string | null, step: WorkflowStep): boolean {
  const current = workflowStep(stage)
  return current !== null && stepIndex(current) >= stepIndex(step)
}

/** The stage Send itinerary moves to, unless the trip is already further along. */
export function stageAfterSendingItinerary(stage: string | null): string | null {
  const current = workflowStep(stage)
  if (current === null) return null
  return stepIndex(current) < stepIndex('itinerarySent') ? 'Itinerary Sent' : null
}

/** Client approved the itinerary: only from Itinerary Sent. */
export const canApproveItinerary = (stage: string | null) => stage === 'Itinerary Sent'

/**
 * Client emails are in TEST MODE in production, the same rule as the org's email buttons
 * (IWB_Send_Planning_Fee_Email, IWB_Send_Contract_And_Payment): only addresses containing
 * "+livetest" are sent to. Turn this off together with those flows at go-live.
 */
export const CLIENT_EMAIL_TEST_MODE = true

export function emailBlocked(email: string | null): 'noEmail' | 'testMode' | null {
  if (!email || !email.includes('@')) return 'noEmail'
  if (CLIENT_EMAIL_TEST_MODE && !email.toLowerCase().includes('+livetest')) return 'testMode'
  return null
}

const DIGITAL_ITINERARY = 'https://italy-with-bella.my.site.com/digitalitinerary/?id='

/** The digital itinerary's address: from the trip's Link to Digital Itinerary formula, else built. */
export function digitalItineraryUrl(tripId: string, formulaValue: string | null): string {
  const href = /href="([^"]+)"/i.exec(formulaValue ?? '')?.[1]
  return href ? href.replace(/&amp;/g, '&') : `${DIGITAL_ITINERARY}${tripId}`
}

/** The prefilled itinerary email (editable before sending). English: IWB writes to clients in English. */
export function itineraryEmail(input: { clientFirstName: string | null; senderName: string; link: string }): { subject: string; body: string } {
  const greeting = input.clientFirstName ? `Ciao ${input.clientFirstName},` : 'Ciao,'
  const sender = input.senderName.split(/\s+/)[0] || input.senderName
  return {
    subject: 'Your Italy itinerary is ready',
    body: [
      greeting,
      '',
      'Your itinerary is ready! We’ve mapped out your days in Italy, from where you’ll stay to the experiences we’ve chosen just for you. You can see it all here:',
      '',
      input.link,
      '',
      'Take your time with it, and tell us what you love and anything you’d like to change. Once it feels just right, we’ll put together your pricing.',
      '',
      'A presto,',
      sender,
      'Italy With Bella',
    ].join('\n'),
  }
}

/** Send pricing is offered from Itinerary Sent on (with a confirm before approval), and resent after. */
export function canSendPricing(stage: string | null): boolean {
  const current = workflowStep(stage)
  return current !== null && stepIndex(current) >= stepIndex('itinerarySent') && stepIndex(current) <= stepIndex('pricingSent')
}

/** Pricing before the client approved the itinerary: allowed, but asked first. */
export const pricingBeforeApproval = (stage: string | null) => workflowStep(stage) === 'itinerarySent'

/** The stage Send pricing moves to, unless the trip is already further along. */
export function stageAfterSendingPricing(stage: string | null): string | null {
  const current = workflowStep(stage)
  if (current === null) return null
  return stepIndex(current) < stepIndex('pricingSent') ? 'Pricing Sent' : null
}

/** The prefilled pricing email (editable before sending). */
export function pricingEmail(input: { clientFirstName: string | null; senderName: string; link: string; price: string | null; approved?: boolean }): {
  subject: string
  body: string
} {
  const greeting = input.clientFirstName ? `Ciao ${input.clientFirstName},` : 'Ciao,'
  const sender = input.senderName.split(/\s+/)[0] || input.senderName
  return {
    subject: 'Your Italy trip pricing',
    body: [
      greeting,
      '',
      input.approved === false
        ? 'Your trip pricing is ready! You’ll find it in the Pricing section of your itinerary:'
        : 'Thank you for approving your itinerary! Your trip pricing is ready, and you’ll find it in the Pricing section of your itinerary:',
      '',
      input.link,
      '',
      ...(input.price ? [`Your trip total: ${input.price}`, ''] : []),
      'Have a look, and let us know if you have any questions. When you’re ready, we’ll send over your contract and payment details to secure your trip.',
      '',
      'A presto,',
      sender,
      'Italy With Bella',
    ].join('\n'),
  }
}