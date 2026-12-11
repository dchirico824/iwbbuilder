import { describe, expect, it } from 'vitest'

import { MAX_FILE_BYTES, contentDisposition, formatSize, safeFileName, servedAs, titleOf, uploadProblem } from './booking-files'

describe('uploads', () => {
  it('accepts PDFs and images up to 10 MB', () => {
    expect(uploadProblem({ name: 'Hotel confirmation.PDF', size: 2000 })).toBeNull()
    expect(uploadProblem({ name: 'ticket.jpg', size: MAX_FILE_BYTES })).toBeNull()
  })
  it('refuses empty, too big, and other types', () => {
    expect(uploadProblem({ name: 'a.pdf', size: 0 })).toBe('empty')
    expect(uploadProblem({ name: 'a.pdf', size: MAX_FILE_BYTES + 1 })).toBe('tooBig')
    expect(uploadProblem({ name: 'page.html', size: 10 })).toBe('type')
    expect(uploadProblem({ name: 'noext', size: 10 })).toBe('type')
  })
  it('cleans names and titles', () => {
    expect(safeFileName('C:\\fakepath\\Voucher "Rome".pdf')).toBe('Voucher Rome.pdf')
    expect(titleOf('Treno Roma–Firenze.pdf')).toBe('Treno Roma–Firenze')
    expect(titleOf('.pdf')).toBe('.pdf')
  })
})

describe('downloads', () => {
  it('opens PDFs and images inline, downloads anything else', () => {
    expect(servedAs('PDF')).toEqual({ contentType: 'application/pdf', inline: true })
    expect(servedAs('png')).toEqual({ contentType: 'image/png', inline: true })
    expect(servedAs('html')).toEqual({ contentType: 'application/octet-stream', inline: false })
    expect(servedAs('svg')).toEqual({ contentType: 'application/octet-stream', inline: false })
    expect(servedAs(null).inline).toBe(false)
  })
  it('writes a header-safe Content-Disposition', () => {
    expect(contentDisposition('Treno Roma–Firenze.pdf', true)).toBe(
      `inline; filename="Treno Roma_Firenze.pdf"; filename*=UTF-8''Treno%20Roma%E2%80%93Firenze.pdf`,
    )
    expect(contentDisposition('a\r\nb.pdf', false)).toBe(`attachment; filename="ab.pdf"; filename*=UTF-8''ab.pdf`)
  })
  it('formats sizes', () => {
    expect(formatSize(512)).toBe('512 B')
    expect(formatSize(1536)).toBe('1.5 KB')
    expect(formatSize(3 * 1024 * 1024)).toBe('3.0 MB')
  })
})
