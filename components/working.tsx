'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { ItalianBreak } from '@/components/italian-treats'
import { useStrings } from '@/lib/i18n/client'
import { currentStep, estimatedProgress, WorkingController, type Progress, type ProgressOptions, type WorkingState } from '@/lib/working'

/**
 * One feedback pattern for every save, send and stage change: a dimmed, lightly blurred overlay
 * with the brand spinner while work runs (lib/working.ts timing), then a toast. Wraps the app in
 * app/layout.tsx; components call useWorking().
 */

type ToastKind = 'success' | 'error'
/** A button on a toast, e.g. Undo after a move. */
export interface ToastAction {
  label: string
  onClick: () => void
}
interface Toast {
  id: number
  text: string
  kind: ToastKind
  action?: ToastAction
}

interface WorkingApi {
  /**
   * Run `work` behind the overlay. Undefined when other work is still running (double click).
   * With `progress` (long work: reading calls, planning, building), a ring fills toward 100%.
   */
  run<T>(label: string, work: () => Promise<T>, progress?: ProgressOptions): Promise<T | undefined>
  busy: boolean
  toast(text: string, kind?: ToastKind, action?: ToastAction): void
}

const WorkingContext = createContext<WorkingApi | null>(null)

export function useWorking(): WorkingApi {
  const api = useContext(WorkingContext)
  if (!api) throw new Error('useWorking needs <WorkingProvider>')
  return api
}

export function WorkingProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WorkingState>({ busy: false, visible: false, label: null })
  const [toasts, setToasts] = useState<Toast[]>([])
  const t = useStrings()
  const controller = useRef<WorkingController | null>(null)
  if (!controller.current) controller.current = new WorkingController(setState)
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((toast) => toast.id !== id)), [])
  const toast = useCallback(
    (text: string, kind: ToastKind = 'success', action?: ToastAction) => {
      const id = nextId.current++
      setToasts((all) => [...all.slice(-3), { id, text, kind, action }])
      // Success fades on its own (longer when it offers an action); an error stays until dismissed.
      if (kind === 'success') setTimeout(() => dismiss(id), action ? 10000 : 4000)
    },
    [dismiss],
  )

  const run = useCallback(async <T,>(label: string, work: () => Promise<T>, progress?: ProgressOptions): Promise<T | undefined> => {
    const working = controller.current!
    if (!working.start(label, progress)) return undefined
    try {
      return await work()
    } finally {
      if (progress && working.current.visible) {
        working.complete()
        await new Promise((resolve) => setTimeout(resolve, 350))
      }
      await new Promise<void>((resolve) => working.finish(resolve))
    }
  }, [])

  const api = useMemo(() => ({ run, busy: state.busy, toast }), [run, state.busy, toast])

  return (
    <WorkingContext.Provider value={api}>
      <div aria-busy={state.busy}>{children}</div>
      {state.visible && <WorkingOverlay label={state.label} progress={state.progress ?? null} />}
      <div className="pointer-events-none fixed bottom-20 right-6 z-50 flex w-full max-w-sm flex-col items-end gap-2" aria-live="polite">
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3 text-sm shadow-lg ${
              item.kind === 'error' ? 'bg-red-700 text-white' : 'bg-iwb-green text-iwb-canvas'
            }`}
          >
            <span aria-hidden>{item.kind === 'error' ? '!' : '✓'}</span>
            <span className="flex-1">{item.text}</span>
            {item.action && (
              <button
                type="button"
                className="font-semibold underline underline-offset-2 hover:no-underline"
                onClick={() => {
                  dismiss(item.id)
                  item.action!.onClick()
                }}
              >
                {item.action.label}
              </button>
            )}
            <button type="button" className="opacity-70 hover:opacity-100" onClick={() => dismiss(item.id)} aria-label={t.working.dismiss}>
              ×
            </button>
          </div>
        ))}
      </div>
    </WorkingContext.Provider>
  )
}

/** Below the top bar: the working area dims and blurs, with the brand spinner and what is happening. */
function WorkingOverlay({ label, progress }: { label: string | null; progress: Progress | null }) {
  const t = useStrings()
  if (progress) return <ProgressOverlay label={label ?? t.working.working} progress={progress} />
  return (
    <div
      className="fixed inset-x-0 bottom-0 top-11 z-40 flex items-center justify-center bg-[rgba(16,52,50,0.35)] backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-3 rounded-3xl bg-iwb-canvas/95 px-8 py-6 shadow-xl">
        <Spinner />
        <span className="font-button text-sm text-iwb-green">{label ?? t.working.working}</span>
      </div>
    </div>
  )
}

/**
 * Long work (Peter, Dec 16 2026: "a percentage … that fills up as it's getting closer to the end"):
 * a ring that fills with the estimated percentage, the step it is on, and a note that it takes a while.
 */
function ProgressOverlay({ label, progress }: { label: string; progress: Progress }) {
  const t = useStrings()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const percent = estimatedProgress(now - progress.startedAt, progress.expectedMs, progress.done)
  const step = progress.done ? t.working.done : currentStep(percent, progress.steps)
  const circumference = 2 * Math.PI * 34
  return (
    <div
      className="fixed inset-x-0 bottom-0 top-11 z-40 flex items-center justify-center bg-[rgba(16,52,50,0.35)] backdrop-blur-[2px]"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={label}
    >
      <div className="flex w-80 flex-col items-center gap-3 rounded-3xl bg-iwb-canvas/95 px-8 py-6 text-center shadow-xl">
        <div className="relative h-24 w-24">
          <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90" aria-hidden>
            <circle cx="40" cy="40" r="34" fill="none" stroke="#113433" strokeOpacity="0.15" strokeWidth="7" />
            <circle
              cx="40"
              cy="40"
              r="34"
              fill="none"
              stroke="#E1AF78"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - percent / 100)}
              style={{ transition: 'stroke-dashoffset 250ms linear' }}
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center font-button text-lg font-bold text-iwb-green">{percent}%</span>
        </div>
        <span className="font-button text-sm font-bold text-iwb-green">{label}</span>
        {!progress.done && <ItalianBreak startedAt={progress.startedAt} now={now} />}
        {step && <span className="text-xs text-iwb-charcoal/80">{step}</span>}
        {!progress.done && <span className="text-xs text-iwb-charcoal/60">{t.working.takesAWhile(Math.round(progress.expectedMs / 1000))}</span>}
      </div>
    </div>
  )
}

/** Green ring with an apricot arc; pulses instead of spinning for people who prefer less motion. */
export function Spinner({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className="motion-safe:animate-spin motion-reduce:animate-pulse" aria-hidden>
      <circle cx="20" cy="20" r="16" fill="none" stroke="#113433" strokeOpacity="0.2" strokeWidth="4" />
      <path d="M20 4 a16 16 0 0 1 16 16" fill="none" stroke="#E1AF78" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
}

/** Warn before leaving the page with unsaved changes. */
export function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
