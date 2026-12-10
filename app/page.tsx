import { getSession } from '@/lib/auth/session'
import { loadWorkspace } from '@/lib/salesforce/workspace'
import { Workspace } from './workspace'

export const dynamic = 'force-dynamic'

/**
 * Home: My Workspace (Dec 9 2026, after Peter's Italy With Bella prototype). The signed-in
 * designer's open and upcoming trips, in three views, each with a suggested next step.
 * Falls back to the team's most recent trips when the user owns none.
 */
export default async function HomePage() {
  const session = await getSession()
  const { trips, fallback } = await loadWorkspace(session.sf, session.salesforceUserId)
  // Workers Logs: who saw how many trips (Salesforce user Id only; no emails or tokens).
  console.info(`[home] user=${session.salesforceUserId} role=${session.role} trips=${trips.length} fallback=${fallback}`)
  return <Workspace trips={trips} fallback={fallback} openTab={session.can.build ? 'build' : 'bookings'} />
}
