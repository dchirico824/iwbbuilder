import { listLiveTemplates } from '@/lib/salesforce/templates'
import { createClient } from '@/lib/salesforce/client'
import { getSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const session = await getSession()
  const templates = await listLiveTemplates(createClient())

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold">IWB Team</h1>
      <p className="mt-1 text-sm text-stone-600">
        Signed in as {session.email} ({session.role})
      </p>

      <h2 className="mt-8 text-lg font-medium">Live templates</h2>
      <ul className="mt-3 divide-y divide-stone-200 rounded border border-stone-200 bg-white">
        {templates.map((template) => (
          <li key={template.id} className="px-4 py-3 text-sm">
            {template.name}
            {template.nights !== null && (
              <span className="ml-2 text-stone-500">{template.nights} nights</span>
            )}
          </li>
        ))}
        {templates.length === 0 && (
          <li className="px-4 py-3 text-sm text-stone-500">No live templates.</li>
        )}
      </ul>
    </main>
  )
}
