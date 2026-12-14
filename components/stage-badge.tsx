import { MAIN_STAGES, pauseTone, stageNumber } from '@/lib/my-work'
import { PauseLabel } from '@/components/pause-label'

/**
 * A booking line's stage as a badge with a small 7-step meter (Peter, Dec 14 2026: stages should
 * read at a glance). Done segments green, the current one apricot, the rest sand; Booking
 * Complete is solid green with a tick. Paused lines keep their amber / purple PauseLabel.
 */
export function BookingStageBadge({
  stage,
  from,
  fromText,
}: {
  stage: string | null
  from?: string | null
  fromText?: (stage: string) => string
}) {
  if (pauseTone(stage)) return <PauseLabel stage={stage} from={from} fromText={fromText} />
  const step = stageNumber(stage)
  if (step === null) return <span>{stage ?? '—'}</span>
  const total = MAIN_STAGES.length
  if (step === total) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-iwb-green px-2 py-0.5 text-xs font-semibold text-white">
        <span aria-hidden>✓</span>
        {stage}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-iwb-sand bg-white px-2 py-0.5 text-xs font-semibold text-iwb-green">
      <span aria-hidden className="flex gap-[2px]">
        {MAIN_STAGES.map((name, index) => (
          <span
            key={name}
            className={`h-2 w-1.5 rounded-sm ${index + 1 < step ? 'bg-iwb-green' : index + 1 === step ? 'bg-iwb-apricot' : 'bg-iwb-sand'}`}
          />
        ))}
      </span>
      {stage}
      <span className="font-normal text-iwb-charcoal/60">
        {step}/{total}
      </span>
    </span>
  )
}
