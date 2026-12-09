import { describe, expect, it } from 'vitest'

import { JOURNEY_STAGES, isDeferred, journeyStage } from './stages'
import { prioritise, type WorkspaceTripInput } from './priority'

const NOW = new Date('2026-12-09T18:00:00Z')
const trip = (extra: Partial<WorkspaceTripInput>): WorkspaceTripInput => ({
  id: '006',
  name: 'Trip',
  stageName: 'Qualified to buy (Deposit email sent)',
  stageChangedAt: null,
  departureDate: '2027-06-01',
  alerts: [],
  ...extra,
})

describe('stage mapping (proposed)', () => {
  it('maps the org stages onto the seven journey stages', () => {
    expect(JOURNEY_STAGES).toHaveLength(7)
    expect(
      ['Enquiry', 'Presentation Scheduled', 'Decision maker bought in (Deposit paid)', 'Itinerary Sent', 'Itinerary Approved', 'Quoted to Client', 'Contract Signed', 'Tour'].map(journeyStage),
    ).toEqual([0, 0, 1, 2, 3, 4, 6, 6])
  })

  it('knows Deferred and leaves Template and unknown stages out', () => {
    expect(isDeferred('Deferred')).toBe(true)
    expect(journeyStage('Template')).toBeNull()
    expect(journeyStage('Closed Lost')).toBeNull()
  })
})

describe('prioritise', () => {
  it('puts deadline alerts first, with the first alert as the action', () => {
    const p = prioritise(trip({ alerts: ['Final details are due', 'Deposit overdue'] }), NOW)
    expect(p.group).toBe('attention')
    expect(p.action).toEqual({ key: 'alert', message: 'Final details are due', count: 2 })
  })

  it('asks for a follow-up when an itinerary or price has sat 3+ days, and says since when', () => {
    expect(prioritise(trip({ stageName: 'Itinerary Sent', stageChangedAt: '2026-12-05T10:00:00.000+0000' }), NOW)).toMatchObject({
      group: 'attention',
      action: { key: 'followUpItinerary', days: 4, since: '2026-12-05' },
    })
    expect(prioritise(trip({ stageName: 'Pricing Sent', stageChangedAt: '2026-12-08T10:00:00.000+0000' }), NOW).group).not.toBe('attention')
  })

  it('flags departures within 60 days and scheduled presentations as coming up', () => {
    expect(prioritise(trip({ departureDate: '2027-01-08' }), NOW)).toMatchObject({ group: 'soon', action: { key: 'departureReadiness', days: 30 } })
    expect(prioritise(trip({ stageName: 'Presentation Scheduled', departureDate: null }), NOW)).toMatchObject({ group: 'soon', action: { key: 'presentation' } })
    // A past departure is not "coming up"
    expect(prioritise(trip({ departureDate: '2026-11-01' }), NOW).group).toBe('ready')
  })

  it('otherwise suggests the stage’s next step, sooner departures first', () => {
    const building = prioritise(trip({ departureDate: '2027-05-01' }), NOW)
    const later = prioritise(trip({ departureDate: '2027-09-01' }), NOW)
    expect(building).toMatchObject({ group: 'ready', action: { key: 'stageDefault', stage: 1 } })
    expect(building.rank).toBeLessThan(later.rank)
    expect(prioritise(trip({ departureDate: null }), NOW).rank).toBeGreaterThan(later.rank)
  })

  it('ranks attention before soon before ready', () => {
    const ranks = [
      prioritise(trip({ alerts: ['x'] }), NOW),
      prioritise(trip({ departureDate: '2026-12-20' }), NOW),
      prioritise(trip({}), NOW),
    ].map((p) => p.rank)
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks)
  })
})

describe('imageFor', () => {
  it('picks the picture from the destinations, in order', async () => {
    const { imageFor } = await import('../salesforce/workspace')
    expect(imageFor(['Rome', 'Sorrento'])).toBe('coast')
    expect(imageFor(['Rome', 'Cortona'])).toBe('tuscany')
    expect(imageFor(['Venice', 'Bolzano'])).toBe('venice')
    expect(imageFor(['Rome'])).toBe('rome')
    expect(imageFor(['Bari'])).toBe('rome')
    expect(imageFor([])).toBeNull()
  })
})
describe('requestedCities', () => {
  it('keeps place names from the enquiry text and drops sentences', async () => {
    const { requestedCities } = await import('../salesforce/workspace')
    expect(requestedCities('Rome, Florence; Amalfi Coast and Venice')).toEqual(['Rome', 'Florence', 'Amalfi Coast', 'Venice'])
    expect(requestedCities('Rome, but want to be in nature, if highly suggested by you')).toEqual(['Rome'])
    expect(requestedCities(null)).toEqual([])
  })
})