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
