import { describe, expect, it } from 'vitest'

import {
  canApproveItinerary,
  digitalItineraryUrl,
  emailBlocked,
  itineraryEmail,
  reached,
  stageAfterSendingItinerary,
  workflowStep,
} from './workflow'

describe('workflowStep', () => {
  it('maps stages onto Peter’s workflow; Quote Pending is the Pricing step', () => {
    expect(workflowStep('Enquiry')).toBe('build')
    expect(workflowStep('Itinerary Sent')).toBe('itinerarySent')
    expect(workflowStep('Itinerary Approved')).toBe('itineraryApproved')
    expect(workflowStep('Quote Pending')).toBe('pricing')
    expect(workflowStep('Pricing Sent')).toBe('pricingSent')
    expect(workflowStep('Contract Signed')).toBe('contractSigned')
    expect(workflowStep('Deferred')).toBeNull()
    expect(workflowStep(null)).toBeNull()
  })

  it('knows whether a step is reached', () => {
    expect(reached('Itinerary Approved', 'itineraryApproved')).toBe(true)
    expect(reached('Contract Signed', 'itineraryApproved')).toBe(true)
    expect(reached('Itinerary Sent', 'itineraryApproved')).toBe(false)
    expect(reached('Closed Lost', 'build')).toBe(false)
  })
})

describe('stage moves', () => {
  it('sending moves an early trip to Itinerary Sent, never backwards', () => {
    expect(stageAfterSendingItinerary('Enquiry')).toBe('Itinerary Sent')
    expect(stageAfterSendingItinerary('Itinerary Sent')).toBeNull()
    expect(stageAfterSendingItinerary('Quote Pending')).toBeNull()
    expect(stageAfterSendingItinerary('Deferred')).toBeNull()
  })

  it('approval only from Itinerary Sent', () => {
    expect(canApproveItinerary('Itinerary Sent')).toBe(true)
    expect(canApproveItinerary('Enquiry')).toBe(false)
  })
})

describe('emailBlocked', () => {
  it('follows the org’s test mode: only +livetest addresses', () => {
    expect(emailBlocked(null)).toBe('noEmail')
    expect(emailBlocked('client@example.com')).toBe('testMode')
    expect(emailBlocked('Peter+LiveTest@example.com')).toBeNull()
  })
})

describe('digitalItineraryUrl / itineraryEmail', () => {
  it('reads the link from the formula, else builds it', () => {
    expect(digitalItineraryUrl('006X', '<a href="https://x.site.com/digitalitinerary/?id=006X" target="_blank">Link</a>')).toBe(
      'https://x.site.com/digitalitinerary/?id=006X',
    )
    expect(digitalItineraryUrl('006X', null)).toBe('https://italy-with-bella.my.site.com/digitalitinerary/?id=006X')
  })

  it('writes a warm email with the link, signed by the sender’s first name', () => {
    const email = itineraryEmail({ clientFirstName: 'Christy', senderName: 'Bella Rossi', link: 'https://link' })
    expect(email.subject).toBe('Your Italy itinerary is ready')
    expect(email.body.startsWith('Ciao Christy,')).toBe(true)
    expect(email.body).toContain('https://link')
    expect(email.body).toContain('\nBella\nItaly With Bella')
    expect(itineraryEmail({ clientFirstName: null, senderName: 'X', link: 'l' }).body.startsWith('Ciao,')).toBe(true)
  })
})

describe('send pricing', () => {
  it('is offered from Itinerary Sent through Pricing Sent, asking first before approval', async () => {
    const { canSendPricing, pricingBeforeApproval } = await import('./workflow')
    expect(canSendPricing('Enquiry')).toBe(false)
    expect(canSendPricing('Itinerary Sent')).toBe(true)
    expect(canSendPricing('Quote Pending')).toBe(true)
    expect(canSendPricing('Pricing Sent')).toBe(true)
    expect(canSendPricing('Contract Signed')).toBe(false)
    expect(pricingBeforeApproval('Itinerary Sent')).toBe(true)
    expect(pricingBeforeApproval('Itinerary Approved')).toBe(false)
  })

  it('moves to Pricing Sent, never backwards, and writes the total into the email', async () => {
    const { stageAfterSendingPricing, pricingEmail } = await import('./workflow')
    expect(stageAfterSendingPricing('Quote Pending')).toBe('Pricing Sent')
    expect(stageAfterSendingPricing('Itinerary Sent')).toBe('Pricing Sent')
    expect(stageAfterSendingPricing('Pricing Sent')).toBeNull()
    const email = pricingEmail({ clientFirstName: 'Christy', senderName: 'Bella Rossi', link: 'https://link', price: '$2,018.52' })
    expect(email.subject).toBe('Your Italy trip pricing')
    expect(email.body).toContain('Your trip total: $2,018.52')
    expect(email.body).toContain('https://link')
    expect(pricingEmail({ clientFirstName: null, senderName: 'X', link: 'l', price: null }).body).not.toContain('trip total')
  })
})