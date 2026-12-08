import Link from "next/link";
import { signOut } from "@/auth";
import { t, type Locale } from "@/i18n/messages";

export function AppShell({
  locale,
  name,
  roleLabel,
  children,
}: {
  locale: Locale;
  name: string;
  roleLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between bg-green px-6 py-3 text-sand">
        <div className="flex items-center gap-8">
          <Link href="/" className="wordmark text-lg tracking-widest text-sand">
            ITALY WITH BELLA
          </Link>
          <nav className="flex gap-5 text-sm">
            <Link href="/work" className="hover:text-apricot">
              {t(locale, "nav.myWork")}
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span>
            {name} · <span className="text-apricot">{roleLabel}</span>
          </span>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button className="underline-offset-2 hover:underline" type="submit">
              {t(locale, "nav.signOut")}
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </div>
  );
}
