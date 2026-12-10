/**
 * "The app is working" feedback (Peter, Dec 10 2026: "it was hard to tell if it committed … a nice
 * buffering icon to indicate if the system is working"). The timing rules, kept pure so they are
 * unit-tested; components/working.tsx draws the overlay and toasts.
 *
 * - The overlay appears only if the work takes longer than SHOW_AFTER_MS (no flicker on quick saves).
 * - Once shown, it stays at least MIN_VISIBLE_MS (no flash).
 * - One piece of work at a time: a second start while busy is refused (double-click guard).
 */

export const SHOW_AFTER_MS = 250
export const MIN_VISIBLE_MS = 400

export interface WorkingState {
  busy: boolean
  visible: boolean
  label: string | null
}

export interface Clock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export class WorkingController {
  private state: WorkingState = { busy: false, visible: false, label: null }
  private shownAt = 0
  private timer: unknown = null

  constructor(
    private readonly onChange: (state: WorkingState) => void,
    private readonly clock: Clock = realClock,
  ) {}

  get current(): WorkingState {
    return this.state
  }

  /** Begin work. False when something is already running (the click is ignored). */
  start(label: string): boolean {
    if (this.state.busy) return false
    this.set({ busy: true, visible: false, label })
    this.timer = this.clock.setTimeout(() => {
      this.timer = null
      this.shownAt = this.clock.now()
      this.set({ ...this.state, visible: true })
    }, SHOW_AFTER_MS)
    return true
  }

  /** Work is done: hide now, or once the overlay has been up MIN_VISIBLE_MS. Calls `done` then. */
  finish(done?: () => void): void {
    if (this.timer !== null) {
      this.clock.clearTimeout(this.timer)
      this.timer = null
    }
    const end = () => {
      this.set({ busy: false, visible: false, label: null })
      done?.()
    }
    if (!this.state.visible) return end()
    const left = MIN_VISIBLE_MS - (this.clock.now() - this.shownAt)
    if (left <= 0) return end()
    this.clock.setTimeout(end, left)
  }

  private set(next: WorkingState) {
    this.state = next
    this.onChange(next)
  }
}
