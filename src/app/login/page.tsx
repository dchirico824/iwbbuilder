import { signIn } from "@/auth";
import { t } from "@/i18n/messages";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const locale = "en" as const;
  const message =
    error === "invalid_app_access" || error === "invalid_grant"
      ? t(locale, "auth.noAccess")
      : error === "AccessDenied"
        ? t(locale, "auth.wrongDomain")
        : error
          ? t(locale, "error.generic")
          : null;

  return (
    <main className="mx-auto mt-24 max-w-sm rounded-2xl bg-white p-8 text-center shadow-sm">
      <p className="wordmark text-2xl tracking-widest">ITALY WITH BELLA</p>
      <p className="mt-1 text-xs uppercase tracking-widest text-green/70">{t(locale, "app.title")}</p>
      {message && <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-alert">{message}</p>}
      <form
        className="mt-8"
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/" });
        }}
      >
        <button className="btn" type="submit">
          {t(locale, "auth.signIn")}
        </button>
      </form>
      <p className="mt-3 text-xs text-charcoal/70">{t(locale, "auth.signInHelp")}</p>
    </main>
  );
}
