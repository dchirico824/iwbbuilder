import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const domain = process.env.ALLOWED_EMAIL_DOMAIN || "italywithbella.com";

/**
 * Google SSO, IWB Workspace only. Salesforce access is decided per request by the JWT exchange
 * (getCurrentUser): no "IWB Team App Access" permission set → no data.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google({ authorization: { params: { hd: domain, prompt: "select_account" } } })],
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  trustHost: true,
  callbacks: {
    signIn({ profile }) {
      const email = (profile?.email ?? "").toLowerCase();
      return Boolean(profile?.email_verified) && email.endsWith(`@${domain}`);
    },
  },
});
