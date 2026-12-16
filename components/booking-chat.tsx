'use client'

import { useEffect, useState, useTransition } from 'react'

import { loadChat, sendChat } from '@/app/my-work/actions'
import type { ChatMessage } from '@/lib/booking-chat'
import { useStrings } from '@/lib/i18n/client'
import { taskDateTime } from '@/lib/task-date'

/**
 * The conversation about this booking (Peter, Dec 15 2026): questions and issues between the
 * Italian team and the trip builder, kept on the booking as Chatter posts. Sending one pings the
 * other side in Slack with a link back to this task.
 */
export function BookingChat({ bookingId, meId }: { bookingId: string; meId: string | null }) {
  const c = useStrings().booking.chat
  const [messages, setMessages] = useState<ChatMessage[] | null>(null)
  const [text, setText] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    let live = true
    void loadChat(bookingId).then((result) => {
      if (!live) return
      if (result.ok) setMessages(result.messages)
      else setError(result.error)
    })
    return () => {
      live = false
    }
  }, [bookingId])

  function send() {
    if (!text.trim()) return
    setError(null)
    setStatus(null)
    startTransition(async () => {
      const result = await sendChat(bookingId, text)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setMessages(result.messages)
      setText('')
      setStatus(result.slack === 'sent' ? c.pinged : result.slack === 'nobody' ? c.noOneToPing : c.savedNoSlack)
    })
  }

  const mine = (id: string) => Boolean(meId && id.slice(0, 15) === meId.slice(0, 15))

  return (
    <section aria-labelledby="booking-chat" className="rounded-xl border border-iwb-sand bg-white p-3 text-sm">
      <h3 id="booking-chat" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
        {c.title}
      </h3>
      <p className="mt-0.5 text-xs text-iwb-charcoal/60">{c.hint}</p>
      {messages === null && !error && <p className="mt-2 text-xs text-iwb-charcoal/60">{c.loading}</p>}
      {messages && messages.length === 0 && <p className="mt-2 text-xs text-iwb-charcoal/60">{c.empty}</p>}
      {messages && messages.length > 0 && (
        <ol className="mt-2 max-h-72 space-y-2 overflow-y-auto">
          {messages.map((message) => (
            <li key={message.id} className={`rounded-xl px-3 py-2 ${mine(message.authorId) ? 'ml-6 bg-iwb-sand/50' : 'mr-6 bg-iwb-canvas'}`}>
              <p className="text-xs">
                <span className="font-bold text-iwb-green">{message.authorName}</span>{' '}
                <span className="text-iwb-charcoal/60">{taskDateTime(message.createdAt)}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-line">{message.text}</p>
            </li>
          ))}
        </ol>
      )}
      <textarea
        value={text}
        disabled={pending}
        onChange={(event) => setText(event.target.value)}
        placeholder={c.placeholder}
        maxLength={10000}
        rows={2}
        className="mt-2 w-full rounded-2xl border border-iwb-sand px-3 py-2 text-sm disabled:opacity-50"
      />
      <div className="mt-1 flex items-center gap-3">
        <button type="button" className="iwb-button !px-4 !py-1 text-xs" disabled={pending || !text.trim()} onClick={send}>
          {pending ? c.sending : c.send}
        </button>
        {status && <span className="text-xs text-iwb-charcoal/70">{status}</span>}
      </div>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </section>
  )
}
