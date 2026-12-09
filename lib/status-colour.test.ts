import { describe, expect, it } from 'vitest'

import { statusColour } from './status-colour'

const NOW = new Date('2026-12-09T12:00:00.000Z')
const AMBER_DAYS = 3 // placeholder from IWB_Setting__mdt.Status_Amber_Days

describe('statusColour', () => {
  it('is red once past due', () => {
    expect(statusColour('2026-12-08', AMBER_DAYS, NOW)).toBe('red')
  })

  it('is amber on the due date itself', () => {
    expect(statusColour('2026-12-09', AMBER_DAYS, NOW)).toBe('amber')
  })

  it('is amber up to and including the threshold', () => {
    expect(statusColour('2026-12-12', AMBER_DAYS, NOW)).toBe('amber')
  })

  it('is neutral one day beyond the threshold', () => {
    expect(statusColour('2026-12-13', AMBER_DAYS, NOW)).toBe('neutral')
  })

  it('is neutral with no due date', () => {
    expect(statusColour(null, AMBER_DAYS, NOW)).toBe('neutral')
  })

  it('follows the configured window rather than a hardcoded 3', () => {
    // IWB can widen the amber window without a deploy.
    expect(statusColour('2026-12-16', 7, NOW)).toBe('amber')
    expect(statusColour('2026-12-16', 3, NOW)).toBe('neutral')
  })

  it('ignores any time component Salesforce sends', () => {
    expect(statusColour('2026-12-08T00:00:00.000+0000', AMBER_DAYS, NOW)).toBe('red')
  })
})
