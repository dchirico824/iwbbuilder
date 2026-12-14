'use client'

import { useEffect, useRef, useState } from 'react'

import { deleteBookingFile, loadBookingFiles } from '@/app/my-work/actions'
import { useWorking } from '@/components/working'
import { ACCEPT_ATTRIBUTE, formatSize, uploadProblem, type UploadProblem } from '@/lib/booking-files'
import { intlLocale } from '@/lib/i18n'
import { useLocale, useStrings } from '@/lib/i18n/client'
import type { BookingFile } from '@/lib/salesforce/booking-files'

/**
 * Documents on a booking: supplier confirmations, tickets, vouchers. Uploaded as Salesforce
 * Files on the Supplier Booking; downloads go through the app (app/api/booking-files). Loaded
 * when the drawer opens, not with the page, to stay inside Cloudflare's subrequest budget.
 */
export function BookingFiles({ bookingId }: { bookingId: string }) {
  const t = useStrings().booking.files
  const locale = useLocale()
  const working = useWorking()
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<BookingFile[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setFiles(null)
    setFailed(false)
    loadBookingFiles(bookingId)
      .then((list) => {
        if (!live) return
        if (list) setFiles(list)
        else setFailed(true)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [bookingId])

  const problemText = (problem: UploadProblem | 'failed' | 'notFound') =>
    problem === 'tooBig' ? t.tooBig : problem === 'type' ? t.wrongType : problem === 'empty' ? t.empty : t.uploadFailed

  function upload(file: File) {
    setMessage(null)
    const problem = uploadProblem(file)
    if (problem) {
      setMessage(problemText(problem))
      return
    }
    void working.run(t.uploading(file.name), async () => {
      const body = new FormData()
      body.append('file', file)
      const response = await fetch(`/api/booking-files/${bookingId}`, { method: 'POST', body }).catch(() => null)
      const result = (await response?.json().catch(() => null)) as { ok: boolean; problem?: UploadProblem | 'failed' } | null
      if (!result?.ok) {
        const text = problemText(result?.problem ?? 'failed')
        setMessage(text)
        working.toast(text, 'error')
        return
      }
      setFiles(await loadBookingFiles(bookingId))
      working.toast(t.uploaded)
    })
    if (input.current) input.current.value = ''
  }

  function remove(file: BookingFile) {
    if (!window.confirm(t.confirmRemove(file.title))) return
    setMessage(null)
    void working.run(t.removing, async () => {
      const result = await deleteBookingFile(bookingId, file.documentId)
      if (result.files) setFiles(result.files)
      if (!result.ok) {
        setMessage(t.removeFailed)
        working.toast(t.removeFailed, 'error')
      } else working.toast(t.removed)
    })
  }

  const when = (iso: string) => new Date(iso).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <section aria-labelledby={`files-${bookingId}`} className="text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 id={`files-${bookingId}`} className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
          {t.title}
        </h3>
        <label className="cursor-pointer rounded-full border border-iwb-sand px-3 py-1 font-button font-bold text-xs text-iwb-green hover:border-iwb-apricot">
          {t.add}
          <input
            ref={input}
            type="file"
            accept={ACCEPT_ATTRIBUTE}
            className="sr-only"
            disabled={working.busy}
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) upload(file)
            }}
          />
        </label>
      </div>
      <p className="mt-0.5 text-xs text-iwb-charcoal/50">{t.hint}</p>
      {message && <p className="mt-1 text-sm text-red-700">{message}</p>}
      {files === null && !failed && <p className="mt-1 text-iwb-charcoal/60">{t.loading}</p>}
      {failed && <p className="mt-1 text-red-700">{t.loadFailed}</p>}
      {files && files.length === 0 && <p className="mt-1 text-iwb-charcoal/60">{t.none}</p>}
      {files && files.length > 0 && (
        <ul className="mt-1 divide-y divide-iwb-sand/60">
          {files.map((file) => (
            <li key={file.documentId} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                <a
                  href={`/api/booking-files/${bookingId}/${file.versionId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-words font-medium text-iwb-green underline underline-offset-2 hover:text-iwb-apricot"
                >
                  {file.title}
                  {file.extension ? `.${file.extension}` : ''}
                </a>
                <span className="block text-xs text-iwb-charcoal/60">
                  {[formatSize(file.size), file.createdByName, when(file.createdDate)].filter(Boolean).join(' · ')}
                </span>
              </span>
              {file.mine && (
                <button
                  type="button"
                  disabled={working.busy}
                  onClick={() => remove(file)}
                  className="shrink-0 rounded-full px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {t.remove}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
