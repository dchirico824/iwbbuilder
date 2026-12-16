import { describe, expect, it } from 'vitest'

import { MIN_VISIBLE_MS, SHOW_AFTER_MS, WorkingController, type Clock, type WorkingState } from './working'

/** A manual clock: timers run when time is advanced. */
function fakeClock() {
  let now = 0
  let timers: Array<{ at: number; fn: () => void; id: number }> = []
  let nextId = 1
  const clock: Clock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++
      timers.push({ at: now + ms, fn, id })
      return id
    },
    clearTimeout: (handle) => {
      timers = timers.filter((timer) => timer.id !== handle)
    },
  }
  const advance = (ms: number) => {
    const end = now + ms
    for (;;) {
      const due = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      timers = timers.filter((timer) => timer !== due)
      now = due.at
      due.fn()
    }
    now = end
  }
  return { clock, advance }
}

function setup() {
  const { clock, advance } = fakeClock()
  const states: WorkingState[] = []
  const working = new WorkingController((state) => states.push(state), clock)
  return { working, advance, states }
}

describe('WorkingController', () => {
  it('never shows the overlay for quick work', () => {
    const { working, advance } = setup()
    working.start('Saving prices…')
    advance(SHOW_AFTER_MS - 50)
    let finished = false
    working.finish(() => (finished = true))
    expect(finished).toBe(true)
    advance(1000)
    expect(working.current).toEqual({ busy: false, visible: false, label: null })
  })

  it('shows it after the delay and keeps it up the minimum time', () => {
    const { working, advance, states } = setup()
    working.start('Saving prices…')
    advance(SHOW_AFTER_MS)
    expect(working.current).toEqual({ busy: true, visible: true, label: 'Saving prices…' })
    advance(50)
    let finished = false
    working.finish(() => (finished = true))
    expect(finished).toBe(false)
    expect(working.current.visible).toBe(true)
    advance(MIN_VISIBLE_MS - 50)
    expect(finished).toBe(true)
    expect(states.at(-1)).toEqual({ busy: false, visible: false, label: null })
  })

  it('hides at once when the overlay was already up long enough', () => {
    const { working, advance } = setup()
    working.start('Sending itinerary…')
    advance(SHOW_AFTER_MS + MIN_VISIBLE_MS + 10)
    working.finish()
    expect(working.current.busy).toBe(false)
  })

  it('refuses a second start while busy (double click)', () => {
    const { working, advance } = setup()
    expect(working.start('Saving…')).toBe(true)
    expect(working.start('Saving…')).toBe(false)
    working.finish()
    advance(1000)
    expect(working.start('Saving…')).toBe(true)
  })
})

describe('estimatedProgress (Peter, Dec 16 2026)', () => {
  it('fills fast, reaches about 85% at the expected time, never 100 before done', async () => {
    const { estimatedProgress, currentStep } = await import('./working')
    expect(estimatedProgress(0, 60_000)).toBe(0)
    expect(estimatedProgress(60_000, 60_000)).toBeGreaterThanOrEqual(80)
    expect(estimatedProgress(60_000, 60_000)).toBeLessThan(90)
    expect(estimatedProgress(10 * 60_000, 60_000)).toBe(97)
    expect(estimatedProgress(1_000, 60_000, true)).toBe(100)
    expect(currentStep(0, ['a', 'b'])).toBe('a')
    expect(currentStep(60, ['a', 'b'])).toBe('b')
    expect(currentStep(100, ['a', 'b'])).toBe('b')
    expect(currentStep(50, undefined)).toBeNull()
  })
})
