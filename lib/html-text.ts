/**
 * Client text is HTML in Salesforce (Sugati's Itinerary Description); Build edits it as plain
 * text. These two functions are the only way between the two, so a save never changes text the
 * builder did not touch.
 *
 * Bug fixed Dec 10 2026: imported text holds HTML codes such as "Rome&#39;s". The old cleanup
 * decoded only &amp; and &nbsp;, so the box showed "Rome&#39;s", and saving it wrote
 * "Rome&amp;#39;s" back. Now every code is decoded for the box, and only & < > are encoded on save.
 */

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  euro: '€',
  pound: '£',
  copy: '©',
  reg: '®',
  deg: '°',
  middot: '·',
  bull: '•',
  laquo: '«',
  raquo: '»',
  agrave: 'à',
  aacute: 'á',
  egrave: 'è',
  eacute: 'é',
  igrave: 'ì',
  iacute: 'í',
  ograve: 'ò',
  oacute: 'ó',
  ugrave: 'ù',
  uacute: 'ú',
  ccedil: 'ç',
  ntilde: 'ñ',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Agrave: 'À',
  Egrave: 'È',
  Eacute: 'É',
}

/**
 * Decode HTML character codes: named (&amp;), decimal (&#39;) and hex (&#x27;). Repeats until
 * nothing changes, so text already damaged by the old bug ("&amp;#39;") also reads "'".
 */
export function decodeEntities(text: string): string {
  let current = text
  for (let i = 0; i < 3; i++) {
    const next = current.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === '#') {
        const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match
      }
      return NAMED[code] ?? NAMED[code.toLowerCase()] ?? match
    })
    if (next === current) break
    current = next
  }
  return current
}

/** Salesforce HTML → the plain text shown in the box. */
export function stripHtml(html: string | null | undefined): string {
  return decodeEntities(
    (html ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
      .replace(/<[^>]+>/g, ''),
  ).trim()
}

/** The box's plain text → HTML paragraphs. Only & < > are encoded, once. */
export function toHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`)
    .join('')
}