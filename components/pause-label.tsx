import { pauseTone } from '@/lib/my-work'

/**
 * A paused line's stage as a coloured label with a pause icon (Peter, Dec 11 2026: the old "‖" was
 * too easy to miss): amber for Waiting on Client / Partner and On Hold, purple for Modify, with
 * the step it paused from.
 */
export function PauseLabel({ stage, from, fromText }: { stage: string | null; from?: string | null; fromText?: (stage: string) => string }) {
  const tone = pauseTone(stage)
  if (!tone) return null
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
        tone === 'modify' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-900'
      }`}
    >
      <span aria-hidden>⏸</span>
      {stage}
      {from && fromText && <span className="font-normal">· {fromText(from)}</span>}
    </span>
  )
}
