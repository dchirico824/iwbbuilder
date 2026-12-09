/**
 * App configuration, read from Salesforce custom metadata.
 *
 * Everything the Dec 1 and Dec 8 meetings did not settle is a placeholder stored as editable
 * config, not a constant in code, so IWB can retune it without a deploy (and without us).
 * See docs/spec-tasks.md "Placeholder configuration" for the current values and who owns them.
 *
 * Cached per process: these are small tables that change rarely, and a Worker isolate is
 * short-lived enough that staleness is measured in minutes.
 */

import { soqlString, type SalesforceClient } from './client'

export interface DeadlineAlert {
  key: string
  thresholdDays: number
  enabled: boolean
  message: string
}

export interface AppConfig {
  /** A due date this many days away or closer shows amber. Past due shows red. */
  statusAmberDays: number
  /** Days after Contract Signed by which an experience must be booked. */
  experienceBookByDays: number
  /** Username assigned when no lane matches. */
  laneFallbackBooker: string
  deadlineAlerts: DeadlineAlert[]
}

export const CONFIG_DEFAULTS: Omit<AppConfig, 'deadlineAlerts'> = {
  statusAmberDays: 3,
  experienceBookByDays: 2,
  laneFallbackBooker: '',
}

let cached: AppConfig | null = null

function toNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export async function loadConfig(client: SalesforceClient): Promise<AppConfig> {
  if (cached) return cached

  const [settings, rules] = await Promise.all([
    client.soql<{ DeveloperName: string; Value__c: string }>(
      `SELECT DeveloperName, Value__c FROM IWB_Setting__mdt`,
    ),
    client.soql<{
      Alert_Key__c: string
      Threshold_Days__c: number | null
      Enabled__c: boolean
      Message__c: string | null
    }>(
      `SELECT Alert_Key__c, Threshold_Days__c, Enabled__c, Message__c FROM IWB_Deadline_Alert__mdt`,
    ),
  ])

  const byName = new Map(settings.map((row) => [row.DeveloperName, row.Value__c]))

  cached = {
    statusAmberDays: toNumber(byName.get('Status_Amber_Days'), CONFIG_DEFAULTS.statusAmberDays),
    experienceBookByDays: toNumber(
      byName.get('Experience_Book_By_Days'),
      CONFIG_DEFAULTS.experienceBookByDays,
    ),
    laneFallbackBooker: byName.get('Lane_Fallback_Booker') ?? CONFIG_DEFAULTS.laneFallbackBooker,
    deadlineAlerts: rules.map((row) => ({
      key: row.Alert_Key__c,
      thresholdDays: row.Threshold_Days__c ?? 0,
      enabled: row.Enabled__c,
      message: row.Message__c ?? row.Alert_Key__c,
    })),
  }
  return cached
}

/** Confirm lead by component type, for showing a booker why a date is what it is. */
export async function loadConfirmLeads(
  client: SalesforceClient,
): Promise<Map<string, number>> {
  const rows = await client.soql<{ Component_Type__c: string; Lead_Days__c: number }>(
    `SELECT Component_Type__c, Lead_Days__c FROM IWB_Confirm_Lead__mdt`,
  )
  return new Map(rows.map((row) => [row.Component_Type__c, row.Lead_Days__c]))
}

/** Which region a city belongs to, for lane assignment. Blank until IWB fills them in. */
export async function loadRegionFor(
  client: SalesforceClient,
  whereToGoId: string,
): Promise<string | null> {
  const [row] = await client.soql<{ IWB_Region__c: string | null }>(
    `SELECT IWB_Region__c FROM sugati__Where_to_go__c WHERE Id = ${soqlString(whereToGoId)}`,
  )
  return row?.IWB_Region__c ?? null
}

/** Test seam. */
export function clearConfigCache(): void {
  cached = null
}
