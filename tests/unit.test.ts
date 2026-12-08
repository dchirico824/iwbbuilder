import { describe, expect, it } from "vitest";
import { generateKeyPair, exportPKCS8, jwtVerify } from "jose";
import { groupFor, groupWork, todayIn, type WorkItem } from "../src/lib/work";
import { buildClaims } from "../src/lib/salesforce/jwt";
import { roleFor, ROLES } from "../src/config/roles";
import { en, it as itMsgs, t } from "../src/i18n/messages";
import { soqlString } from "../src/lib/salesforce/client";

describe("work grouping", () => {
  const today = "2026-12-08";
  it("buckets by due date", () => {
    expect(groupFor("2026-12-07", today)).toBe("overdue");
    expect(groupFor("2026-12-08", today)).toBe("today");
    expect(groupFor("2026-12-15", today)).toBe("week");
    expect(groupFor("2026-12-16", today)).toBe("later");
    expect(groupFor(null, today)).toBe("noDate");
  });
  it("sorts within a group by due date then title", () => {
    const items: WorkItem[] = [
      { kind: "task", id: "2", title: "B", due: "2026-12-10", tripId: null, tripName: null },
      { kind: "booking", id: "1", title: "A", due: "2026-12-09", tripId: null, tripName: null },
      { kind: "checklist", id: "3", title: "A", due: "2026-12-10", tripId: null, tripName: null },
    ];
    expect(groupWork(items, today).week.map((i) => i.id)).toEqual(["1", "3", "2"]);
  });
  it("uses Rome time for today", () => {
    // 23:30 UTC on Dec 7 is already Dec 8 in Rome
    expect(todayIn("Europe/Rome", new Date("2026-12-07T23:30:00Z"))).toBe("2026-12-08");
  });
});

describe("salesforce JWT", () => {
  it("builds the claims Salesforce expects", () => {
    expect(buildClaims("KEY", "dc@italywithbella.com", "https://login.salesforce.com", 1000)).toEqual({
      iss: "KEY",
      sub: "dc@italywithbella.com",
      aud: "https://login.salesforce.com",
      exp: 1180,
    });
  });
  it("signs RS256 with a PKCS8 key (format openssl produced)", async () => {
    const { SignJWT, importPKCS8 } = await import("jose");
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const pem = await exportPKCS8(privateKey);
    const key = await importPKCS8(pem, "RS256");
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: "RS256" }).setSubject("x").sign(key);
    const { payload } = await jwtVerify(jwt, publicKey);
    expect(payload.sub).toBe("x");
  });
});

describe("roles", () => {
  it("maps known users and defaults others", () => {
    expect(roleFor("Gino@italywithbella.com")).toBe("booker");
    expect(roleFor("someone.new@italywithbella.com")).toBe("trip_builder");
    expect(ROLES.booker.can.seePricing).toBe(false);
  });
});

describe("i18n", () => {
  it("falls back to English when Italian is missing", () => {
    expect(t("it", "work.title")).toBe("Il mio lavoro");
    const missing = (Object.keys(en) as (keyof typeof en)[]).find((k) => !(k in itMsgs))!;
    expect(t("it", missing)).toBe(en[missing]);
  });
});

describe("soql escaping", () => {
  it("escapes quotes and backslashes", () => {
    expect(soqlString("O'Brien\\")).toBe("'O\\'Brien\\\\'");
  });
});
