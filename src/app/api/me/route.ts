import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";

/** Phase 1 "done when": returns the signed-in person's Salesforce user and app role. */
export async function GET() {
  const u = await getCurrentUser();
  return NextResponse.json({
    username: u.username,
    salesforceUserId: u.sfUserId,
    name: u.name,
    role: u.role,
    locale: u.locale,
    can: u.roleConfig.can,
  });
}
