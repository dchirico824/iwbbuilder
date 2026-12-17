/**
 * What trip builders taught the AI (Derek, Dec 17 2026: "a place to let the AI know what mistakes
 * it made and how to correct them", and "make sure the AI is seeing new trips I am editing").
 *
 * Kept as a Salesforce File titled "IWB AI Lessons", next to the IWB Build Standard (no app
 * database, no new fields): one lesson per line, newest last, the last 80 kept. Every plan reads
 * them. Derek can open the File in Salesforce to edit or delete a lesson.
 */

import { Buffer } from 'node:buffer'

import { BUILD_STANDARD_TITLE } from './build-standard'
import { soqlString, type SalesforceClient } from './client'

export const LESSONS_TITLE = 'IWB AI Lessons'
const MAX_LESSONS = 80
const CACHE_MS = 2 * 60 * 1000

let cached: { at: number; text: string } | null = null

/** Pure: the file with new lessons added, deduplicated, the oldest dropped past the cap. */
export function withLessons(current: string, lessons: readonly string[], stamp: string): string {
  const lines = current.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('- '))
  const known = new Set(lines.map((l) => l.replace(/^- \S+ \([^)]*\): /, '').toLowerCase()))
  for (const raw of lessons) {
    const lesson = raw.replace(/\s+/g, ' ').trim().slice(0, 400)
    if (!lesson || known.has(lesson.toLowerCase())) continue
    known.add(lesson.toLowerCase())
    lines.push(`- ${stamp}: ${lesson}`)
  }
  return `${lines.slice(-MAX_LESSONS).join('\n')}\n`
}

async function latest(client: SalesforceClient): Promise<{ id: string; documentId: string } | null> {
  const [row] = await client.soql<{ Id: string; ContentDocumentId: string }>(
    `SELECT Id, ContentDocumentId FROM ContentVersion WHERE Title = ${soqlString(LESSONS_TITLE)} AND IsLatest = true ORDER BY CreatedDate DESC LIMIT 1`,
  )
  return row ? { id: row.Id, documentId: row.ContentDocumentId } : null
}

/** The lessons as text for the planner, or '' when there are none. */
export async function loadLessons(client: SalesforceClient, now = Date.now()): Promise<string> {
  if (cached && now - cached.at < CACHE_MS) return cached.text
  let text = ''
  try {
    const version = await latest(client)
    if (version && client.fileData) {
      const response = await client.fileData(version.id)
      if (response.ok) text = (await response.text()).slice(0, 40_000)
    }
  } catch (error) {
    console.error('AI lessons not read', error)
  }
  cached = { at: now, text }
  return text
}

/** Add lessons (a new version of the File; the first time, the File is put on the Build Standard's record). */
export async function addLessons(client: SalesforceClient, lessons: readonly string[], who: string): Promise<number> {
  const clean = lessons.map((l) => String(l ?? '').trim()).filter(Boolean).slice(0, 10)
  if (clean.length === 0) return 0
  const version = await latest(client)
  let current = ''
  if (version && client.fileData) {
    const response = await client.fileData(version.id)
    if (response.ok) current = await response.text()
  }
  const stamp = `${new Date().toISOString().slice(0, 10)} (${who.replace(/[()]/g, '').slice(0, 40) || 'builder'})`
  const next = withLessons(current, clean, stamp)
  const data = Buffer.from(next, 'utf8').toString('base64')
  if (version) {
    await client.create('ContentVersion', { ContentDocumentId: version.documentId, Title: LESSONS_TITLE, PathOnClient: 'iwb-ai-lessons.txt', VersionData: data })
  } else {
    // Where the Build Standard lives, so the same people can read it.
    const [standard] = await client.soql<{ ContentDocumentId: string }>(
      `SELECT ContentDocumentId FROM ContentVersion WHERE Title = ${soqlString(BUILD_STANDARD_TITLE)} AND IsLatest = true ORDER BY CreatedDate DESC LIMIT 1`,
    )
    const [link] = standard
      ? await client.soql<{ LinkedEntityId: string }>(
          `SELECT LinkedEntityId FROM ContentDocumentLink WHERE ContentDocumentId = ${soqlString(standard.ContentDocumentId)}`,
        ).then((rows) => rows.filter((r) => r.LinkedEntityId.startsWith('006')))
      : []
    await client.create('ContentVersion', {
      Title: LESSONS_TITLE,
      PathOnClient: 'iwb-ai-lessons.txt',
      VersionData: data,
      ...(link ? { FirstPublishLocationId: link.LinkedEntityId } : {}),
    })
  }
  cached = null
  return clean.length
}
