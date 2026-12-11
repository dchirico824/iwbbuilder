import { describe, expect, it } from 'vitest'

import { decodeEntities, stripHtml, toHtml } from './html-text'

describe('client text in Build', () => {
  it('shows HTML codes as the characters they stand for', () => {
    expect(stripHtml('<p>The Spanish Steps are Rome&#39;s great staircase.</p>')).toBe("The Spanish Steps are Rome's great staircase.")
    expect(decodeEntities('caff&egrave; &amp; gelato &#x27;n&#8217; more&hellip;')).toBe("caffè & gelato 'n’ more…")
  })

  it('repairs text the old bug double-encoded', () => {
    expect(stripHtml('<p>Rome&amp;#39;s</p>')).toBe("Rome's")
  })

  it('leaves unknown codes and plain ampersands alone', () => {
    expect(decodeEntities('R&D &zzz; & co')).toBe('R&D &zzz; & co')
  })

  it('saves without re-encoding: one round trip keeps the text, two change nothing more', () => {
    const shown = stripHtml('<p>Rome&#39;s &quot;best&quot; &amp; oldest</p><p>Second &lt;para&gt;</p>')
    expect(shown).toBe('Rome\'s "best" & oldest\n\nSecond <para>')
    const saved = toHtml(shown)
    expect(saved).toBe('<p>Rome\'s "best" &amp; oldest</p><p>Second &lt;para&gt;</p>')
    expect(stripHtml(saved)).toBe(shown)
    expect(toHtml(stripHtml(saved))).toBe(saved)
  })

  it('keeps line breaks and paragraphs', () => {
    expect(stripHtml('<p>One<br>Two</p><p class="x">Three</p>')).toBe('One\nTwo\n\nThree')
  })
})