/**
 * Thin Salesforce REST client. Every read and write in the app goes through here.
 */

import { credentialsFromEnv, getSession, type SalesforceCredentials } from './auth'

const API_VERSION = 'v68.0'

export interface SalesforceClient {
  soql<T>(query: string): Promise<T[]>
  create(sobject: string, fields: Record<string, unknown>): Promise<string>
  update(sobject: string, id: string, fields: Record<string, unknown>): Promise<void>
}

class SalesforceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errorCode?: string,
  ) {
    super(message)
    this.name = 'SalesforceError'
  }
}

export function createClient(credentials: SalesforceCredentials = credentialsFromEnv()): SalesforceClient {
  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    const session = await getSession(credentials)
    const response = await fetch(`${session.instanceUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

    const text = await response.text()
    const parsed = text ? JSON.parse(text) : null
    if (!response.ok) {
      const first = Array.isArray(parsed) ? parsed[0] : parsed
      throw new SalesforceError(
        `${method} ${path} failed: ${first?.message ?? response.statusText}`,
        response.status,
        first?.errorCode,
      )
    }
    return parsed
  }

  return {
    /** Runs SOQL, following pagination, with Salesforce's `attributes` noise stripped. */
    async soql<T>(query: string): Promise<T[]> {
      let path = `/services/data/${API_VERSION}/query?q=${encodeURIComponent(query)}`
      const records: T[] = []
      for (;;) {
        const page = (await call('GET', path)) as {
          records: Array<Record<string, unknown>>
          done: boolean
          nextRecordsUrl?: string
        }
        for (const record of page.records) {
          const { attributes: _ignored, ...rest } = record
          records.push(rest as T)
        }
        if (page.done || !page.nextRecordsUrl) break
        path = page.nextRecordsUrl
      }
      return records
    },

    async create(sobject, fields) {
      const result = (await call('POST', `/services/data/${API_VERSION}/sobjects/${sobject}`, fields)) as {
        id: string
      }
      return result.id
    },

    async update(sobject, id, fields) {
      await call('PATCH', `/services/data/${API_VERSION}/sobjects/${sobject}/${id}`, fields)
    },
  }
}

/** Escape a value for safe interpolation into a SOQL string literal. */
export function soqlString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}
