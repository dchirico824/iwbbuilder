import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { getEnv } from "./env";
import { SfClient } from "./salesforce/client";
import { SfAuthError } from "./salesforce/jwt";
import { ROLES, roleFor, type Role, type RoleConfig } from "@/config/roles";
import type { Locale } from "@/i18n/messages";

export interface CurrentUser {
  username: string;
  sfUserId: string;
  name: string;
  role: Role;
  roleConfig: RoleConfig;
  locale: Locale;
  sf: SfClient;
}

/**
 * Google email = Salesforce username at IWB (all usernames are @italywithbella.com emails).
 * If a username ever differs, add a mapping here rather than a lookup with an admin token.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  const env = getEnv();
  let username = env.DEV_LOGIN_AS && process.env.NODE_ENV !== "production" ? env.DEV_LOGIN_AS : undefined;
  if (!username) {
    const session = await auth();
    username = session?.user?.email?.toLowerCase();
  }
  if (!username) redirect("/login");

  const sf = SfClient.forUser(username);
  try {
    const s = await sf.session();
    const [u] = await sf.query<{ Name: string; LanguageLocaleKey: string }>(
      `SELECT Name, LanguageLocaleKey FROM User WHERE Id = '${s.userId}'`,
    );
    const role = roleFor(username);
    const cookieLocale = (await cookies()).get("locale")?.value;
    const locale: Locale = cookieLocale === "it" || cookieLocale === "en" ? cookieLocale : u?.LanguageLocaleKey?.startsWith("it") ? "it" : "en";
    return { username, sfUserId: s.userId, name: u?.Name ?? username, role, roleConfig: ROLES[role], locale, sf };
  } catch (e) {
    if (e instanceof SfAuthError) redirect(`/login?error=${encodeURIComponent(e.code)}`);
    throw e;
  }
}
