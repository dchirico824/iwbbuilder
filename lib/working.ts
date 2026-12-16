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
  /** Long work (Peter, Dec 16 2026): how long it usually takes, to show a filling progress ring. */
  progress?: Progress | null
}

/** A long piece of work's expected length and the steps to name as it goes. */
export interface ProgressOptions {
  expectedMs: number
  steps?: readonly string[]
}

export interface Progress extends ProgressOptions {
  startedAt: number
  /** The work has finished: show 100%. */
  done: boolean
}

/**
 * The percentage to show for long work whose real progress is unknown (an AI call, a Salesforce
 * insert): it fills quickly at first, reaches about 85% at the expected time, then creeps toward
 * 97% so it never looks finished before it is. 100 only once the work is done.
 */
export function estimatedProgress(elapsedMs: number, expectedMs: number, done = false): number {
  if (done) return 100
  if (elapsedMs <= 0 || expectedMs <= 0) return 0
  return Math.min(97, Math.round(97 * (1 - Math.exp((-1.95 * elapsedMs) / expectedMs))))
}

/** The step to name at this percentage: steps share the bar evenly. */
export function currentStep(percent: number, steps: readonly string[] | undefined): string | null {
  if (!steps || steps.length === 0) return null
  return steps[Math.min(steps.length - 1, Math.floor((percent / 100) * steps.length))]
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
  start(label: string, progress?: ProgressOptions): boolean {
    if (this.state.busy) return false
    this.set({ busy: true, visible: false, label, ...(progress ? { progress: { ...progress, startedAt: this.clock.now(), done: false } } : {}) })
    this.timer = this.clock.setTimeout(() => {
      this.timer = null
      this.shownAt = this.clock.now()
      this.set({ ...this.state, visible: true })
    }, SHOW_AFTER_MS)
    return true
  }

  /** Long work is done: the ring shows 100% for a moment before the overlay goes. */
  complete(): void {
    if (this.state.progress && this.state.visible) this.set({ ...this.state, progress: { ...this.state.progress, done: true } })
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
