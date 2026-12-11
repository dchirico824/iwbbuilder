/**
 * Thin Salesforce REST client. Every read and write in the app goes through here.
 *
 * Acts as a **specific Salesforce user** (decision #3). The token comes from the per-user
 * JWT exchange in `jwt.ts`, so queries and writes are subject to that user's permissions,
 * sharing and field-level security — there is no shared admin connection.
 *
 * `createClient()` with no argument acts as the dev/script user (`DEV_LOGIN_AS`, or
 * `SF_USERNAME` locally). Request paths should pass the signed-in username instead, which
 * `getSession()` in lib/auth/session.ts does for them.
 */

import { getEnv } from '../env'
import { getSfSession, SfAuthError } from './jwt'

export interface SalesforceClient {
  soql<T>(query: string): Promise<T[]>
  create(sobject: string, fields: Record<string, unknown>): Promise<string>
  update(sobject: string, id: string, fields: Record<string, unknown>): Promise<void>
  /** Insert records in the order given, all or none per call of up to 200 (sObject Collections). */
  createMany(sobject: string, records: Array<Record<string, unknown>>): Promise<string[]>
  /** Delete records by Id, all or none per call of up to 200. They go to the recycle bin. */
  deleteMany(ids: readonly string[]): Promise<void>
  /** Update records, all or none per call of up to 200 (one subrequest per 200, not per record). */
  updateMany(sobject: string, records: ReadonlyArray<{ id: string; fields: Record<string, unknown> }>): Promise<void>
  /** Run a standard invocable action (e.g. emailSimple) as the user; throws if it fails. */
  action?(name: string, inputs: Record<string, unknown>): Promise<void>
  /** A Salesforce File's bytes (ContentVersion VersionData) as the user, for the image proxy. */
  fileData?(contentVersionId: string): Promise<Response>
  /** Run one of our invocable Apex actions as the user; returns its output values. */
  apex?(className: string, inputs: Record<string, unknown>): Promise<Record<string, unknown>>
}

export class SalesforceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errorCode?: string,
  ) {
    super(message)
    this.name = 'SalesforceError'
  }
}

export function createClient(username?: string): SalesforceClient {
  const env = getEnv()
  const actAs = username ?? env.DEV_LOGIN_AS
  if (!actAs) {
    throw new SfAuthError(
      'config',
      'No Salesforce user to act as. Sign in, or set DEV_LOGIN_AS (or SF_USERNAME) for scripts.',
    )
  }

  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    const session = await getSfSession(env, actAs!)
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

  const api = `/services/data/${env.SF_API_VERSION}`

  return {
    /** Runs SOQL, following pagination, with Salesforce's `attributes` noise stripped. */
    async soql<T>(query: string): Promise<T[]> {
      let path = `${api}/query?q=${encodeURIComponent(query)}`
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

    async action(name, inputs) {
      const results = (await call('POST', `${api}/actions/standard/${encodeURIComponent(name)}`, { inputs: [inputs] })) as Array<{
        isSuccess: boolean
        errors: Array<{ message: string; statusCode?: string }> | null
      }>
      const failed = results?.find((result) => !result.isSuccess)
      if (failed) {
        const error = failed.errors?.[0]
        throw new SalesforceError(`Action ${name} failed: ${error?.message ?? 'unknown error'}`, 400, error?.statusCode)
      }
    },

    async apex(className, inputs) {
      if (!/^IWB[A-Za-z0-9_]+$/.test(className)) throw new SalesforceError(`Not an IWB action: ${className}`, 400)
      const results = (await call('POST', `${api}/actions/custom/apex/${className}`, { inputs: [inputs] })) as Array<{
        isSuccess: boolean
        outputValues: Record<string, unknown> | null
        errors: Array<{ message: string; statusCode?: string }> | null
      }>
      const first = results?.[0]
      if (!first?.isSuccess) {
        const error = first?.errors?.[0]
        throw new SalesforceError(`Action ${className} failed: ${error?.message ?? 'unknown error'}`, 400, error?.statusCode)
      }
      return first.outputValues ?? {}
    },

    async fileData(contentVersionId) {
      if (!/^068[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(contentVersionId)) throw new SalesforceError('Not a file version id', 400)
      const session = await getSfSession(env, actAs!)
      return fetch(`${session.instanceUrl}${api}/sobjects/ContentVersion/${contentVersionId}/VersionData`, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      })
    },

    async create(sobject, fields) {
      const result = (await call('POST', `${api}/sobjects/${sobject}`, fields)) as { id: string }
      return result.id
    },

    async update(sobject, id, fields) {
      await call('PATCH', `${api}/sobjects/${sobject}/${id}`, fields)
    },

    async createMany(sobject, records) {
      const ids: string[] = []
      // Records keep their order within a call, so Ids grow in the order given — option
      // groups rely on that (the oldest line in a choice group is the included one).
      for (let start = 0; start < records.length; start += 200) {
        const chunk = records
          .slice(start, start + 200)
          .map((fields) => ({ attributes: { type: sobject }, ...fields }))
        const results = (await call('POST', `${api}/composite/sobjects`, {
          allOrNone: true,
          records: chunk,
        })) as Array<{ id: string | null; success: boolean; errors: Array<{ message: string; statusCode?: string }> }>
        const failed = firstRealFailure(results)
        if (failed) {
          const error = failed.errors[0]
          throw new SalesforceError(`Insert ${sobject} failed: ${error.message}`, 400, error.statusCode)
        }
        ids.push(...results.map((result) => result.id as string))
      }
      return ids
    },

    async updateMany(sobject, records) {
      for (let start = 0; start < records.length; start += 200) {
        const chunk = records
          .slice(start, start + 200)
          .map(({ id, fields }) => ({ attributes: { type: sobject }, id, ...fields }))
        const results = (await call('PATCH', `${api}/composite/sobjects`, { allOrNone: true, records: chunk })) as Array<{
          success: boolean
          errors: Array<{ message: string; statusCode?: string }>
        }>
        const failed = firstRealFailure(results)
        if (failed) {
          const error = failed.errors[0]
          throw new SalesforceError(`Update ${sobject} failed: ${error.message}`, 400, error.statusCode)
        }
      }
    },

    async deleteMany(ids) {
      for (let start = 0; start < ids.length; start += 200) {
        const chunk = ids.slice(start, start + 200).map(encodeURIComponent).join(',')
        const results = (await call('DELETE', `${api}/composite/sobjects?allOrNone=true&ids=${chunk}`)) as Array<{
          success: boolean
          errors: Array<{ message: string; statusCode?: string }>
        }>
        const failed = firstRealFailure(results)
        if (failed) {
          const error = failed.errors[0]
          throw new SalesforceError(`Delete failed: ${error.message}`, 400, error.statusCode)
        }
      }
    },
  }
}

/**
 * The failure worth reporting from an allOrNone collection call: every record but the bad one
 * fails with ALL_OR_NONE_OPERATION_ROLLED_BACK, which says nothing. Adds the record's position.
 */
function firstRealFailure(
  results: Array<{ success: boolean; errors: Array<{ message: string; statusCode?: string; fields?: string[] }> }>,
): { errors: Array<{ message: string; statusCode?: string }> } | undefined {
  const index = results.findIndex(
    (result) => !result.success && result.errors.some((e) => e.statusCode !== 'ALL_OR_NONE_OPERATION_ROLLED_BACK'),
  )
  const failed = index >= 0 ? results[index] : results.find((result) => !result.success && result.errors.length > 0)
  if (!failed) return undefined
  const real = failed.errors.find((e) => e.statusCode !== 'ALL_OR_NONE_OPERATION_ROLLED_BACK') ?? failed.errors[0]
  const fields = (real as { fields?: string[] }).fields?.length ? ` [${(real as { fields?: string[] }).fields!.join(', ')}]` : ''
  return { errors: [{ message: `record ${index + 1}: ${real.message}${fields}`, statusCode: real.statusCode }] }
}

/** Escape a value for safe interpolation into a SOQL string literal. */
export function soqlString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}
