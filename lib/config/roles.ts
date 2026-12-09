/**
 * Role config — roles, not people (docs/roles.md).
 *
 * Ported from the `phase-1` branch, which had the richer model: a capability set per role
 * and a draft username mapping. Capabilities are what the app should branch on; checking a
 * role name in a component is how a new role silently loses a permission.
 *
 * Every IWB user is a System Administrator with no Salesforce role, so the org can't tell us who
 * books vs. who builds. Until IWB confirms (or we add a field — needs Peter's OK), roles live here.
 * DRAFT mapping: confirm with IWB before go-live.
 */
export type Role = "booker" | "trip_builder" | "liaison" | "insurance_payments" | "owner";

export interface RoleConfig {
  label: { en: string; it: string };
  home: "/my-work" | "/exceptions" | "/dashboard";
  /** What the role may do in the app; Salesforce still enforces its own rules. */
  can: { build: boolean; seePricing: boolean; editChecklist: boolean; reassign: boolean };
}

export const ROLES: Record<Role, RoleConfig> = {
  booker: {
    label: { en: "Booking team", it: "Team prenotazioni" },
    home: "/my-work",
    can: { build: false, seePricing: false, editChecklist: false, reassign: false },
  },
  trip_builder: {
    label: { en: "Trip builder", it: "Trip builder" },
    home: "/my-work",
    can: { build: true, seePricing: true, editChecklist: true, reassign: false },
  },
  liaison: {
    label: { en: "Liaison / QC", it: "Coordinamento / QC" },
    home: "/my-work",
    can: { build: true, seePricing: true, editChecklist: true, reassign: true },
  },
  insurance_payments: {
    label: { en: "Insurance & payments", it: "Assicurazioni e pagamenti" },
    home: "/my-work",
    can: { build: false, seePricing: true, editChecklist: true, reassign: false },
  },
  owner: {
    label: { en: "Owner", it: "Titolare" },
    home: "/my-work",
    can: { build: true, seePricing: true, editChecklist: true, reassign: true },
  },
};

/** DRAFT — Salesforce username → role. Anyone not listed gets DEFAULT_ROLE. */
export const USER_ROLES: Record<string, Role> = {
  // Italian booking team (draft — confirm)
  "daniela@italywithbella.com": "booker",
  "gino@italywithbella.com": "booker",
  "giulia@italywithbella.com": "booker",
  "leonardo@italywithbella.com": "booker",
  "lorenzo@italywithbella.com": "booker",
  "valentina@italywithbella.com": "booker",
  // Liaison / QC
  "marianne@italywithbella.com": "liaison",
  "sam@italywithbella.com": "liaison",
  // Insurance & payments
  "dante@italywithbella.com": "insurance_payments",
  // Owners (draft — confirm)
  "ac@italywithbella.com": "owner",
  "denise@italywithbella.com": "owner",
};

export const DEFAULT_ROLE: Role = "trip_builder";

export function roleFor(username: string): Role {
  return USER_ROLES[username.toLowerCase()] ?? DEFAULT_ROLE;
}
