import { authProvider, signIn } from '@/lib/auth/auth'
import { getStrings } from '@/lib/i18n/server'

/**
 * Sign-in page. Ported from the `phase-1` branch, rewritten against this app's i18n and
 * Tailwind setup.
 *
 * The two failure cases are told apart deliberately: a wrong account domain is the user's
 * mistake, while `invalid_app_access` means they signed in fine but lack the Salesforce
 * permission set — which an admin has to fix, and which a generic "sign-in failed" would
 * send them chasing the wrong thing.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const t = (await getStrings())
  const { error } = await searchParams
  const provider = authProvider()

  const message =
    error === 'invalid_app_access' || error === 'invalid_grant'
      ? t.auth.noAccess
      : error === 'AccessDenied'
        ? t.auth.wrongDomain
        : error
          ? t.auth.generic
          : null

  return (
    <main className="mx-auto mt-24 max-w-sm rounded-2xl border border-iwb-sand bg-white p-8 text-center shadow-sm">
      <p className="text-2xl tracking-widest">ITALY WITH BELLA</p>
      <p className="mt-1 text-xs uppercase tracking-widest text-iwb-charcoal/70">{t.app.name}</p>

      {message && (
        <p className="mt-6 rounded-lg bg-red-50 p-3 text-left text-sm text-red-800">{message}</p>
      )}

      <form
        className="mt-8"
        action={async () => {
          'use server'
          await signIn(provider, { redirectTo: '/' })
        }}
      >
        <button type="submit" className="w-full rounded-2xl bg-iwb-green px-4 py-2 text-sm text-white">
          {provider === 'google' ? t.auth.signInGoogle : t.auth.signIn}
        </button>
      </form>

      <p className="mt-3 text-xs text-iwb-charcoal/70">{t.auth.signInHelp}</p>
    </main>
  )
}
