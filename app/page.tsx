import { getSession } from '@/lib/auth/session'
import { loadWorkspace, type WorkspaceScope } from '@/lib/salesforce/workspace'
import { Workspace } from './workspace'

export const dynamic = 'force-dynamic'

/**
 * Home: My Workspace (Dec 9 2026, after Peter's Italy With Bella prototype). The signed-in
 * designer's open and upcoming trips, in three views, each with a suggested next step.
 * Falls back to the team's most recent trips when the user owns none. `?scope=all` shows every
 * open team trip (Dec 10 2026, testers: "review every trip and filter through").
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const session = await getSession()
  const scope: WorkspaceScope = (await searchParams).scope === 'all' ? 'all' : 'mine'
  const { trips, fallback } = await loadWorkspace(session.sf, session.salesforceUserId, new Date(), scope)
  // Workers Logs: who saw how many trips (Salesforce user Id only; no emails or tokens).
  console.info(`[home] user=${session.salesforceUserId} role=${session.role} scope=${scope} trips=${trips.length} fallback=${fallback}`)
  return (
    <Workspace
      trips={trips}
      fallback={fallback}
      scope={scope}
      userId={session.salesforceUserId}
      canCreate={session.can.build}
      openTab={session.can.build ? 'build' : 'bookings'}
    />
  )
}
