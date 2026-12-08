/**
 * Every UI string goes through t() (CLAUDE.md decision 5). EN is the source; IT may lag —
 * missing IT keys fall back to EN. Keep keys flat and grouped by screen.
 */
export const en = {
  "app.title": "IWB Team",
  "nav.myWork": "My work",
  "nav.trips": "Trips",
  "nav.signOut": "Sign out",
  "auth.signIn": "Sign in with Google",
  "auth.signInHelp": "Use your @italywithbella.com account.",
  "auth.noAccess": "Your account doesn't have access to the IWB Team App yet. Ask an admin to assign the “IWB Team App Access” permission set.",
  "auth.wrongDomain": "Only @italywithbella.com accounts can sign in.",
  "work.title": "My work",
  "work.empty": "Nothing assigned to you. Nice.",
  "work.group.overdue": "Overdue",
  "work.group.today": "Today",
  "work.group.week": "This week",
  "work.group.later": "Later",
  "work.group.noDate": "No due date",
  "work.kind.booking": "Booking",
  "work.kind.checklist": "Checklist",
  "work.kind.task": "Task",
  "work.due": "Due",
  "work.trip": "Trip",
  "booking.stage": "Stage",
  "booking.moveTo": "Move to",
  "booking.save": "Save",
  "booking.saved": "Saved. Salesforce sets the next due date.",
  "booking.supplier": "Supplier",
  "booking.dates": "Dates",
  "booking.note": "Note",
  "booking.updates": "Updates",
  "booking.openInSalesforce": "Open in Salesforce",
  "booking.knowBeforeYouBook": "Know before you book",
  "checklist.markDone": "Mark done",
  "error.generic": "Something went wrong. Try again, or tell Peter what you were doing.",
  "role.label": "Role",
} as const;

export type MessageKey = keyof typeof en;

export const it: Partial<Record<MessageKey, string>> = {
  "app.title": "IWB Team",
  "nav.myWork": "Il mio lavoro",
  "nav.trips": "Viaggi",
  "nav.signOut": "Esci",
  "auth.signIn": "Accedi con Google",
  "auth.signInHelp": "Usa il tuo account @italywithbella.com.",
  "work.title": "Il mio lavoro",
  "work.empty": "Niente da fare per te.",
  "work.group.overdue": "In ritardo",
  "work.group.today": "Oggi",
  "work.group.week": "Questa settimana",
  "work.group.later": "Più avanti",
  "work.group.noDate": "Senza scadenza",
  "work.kind.booking": "Prenotazione",
  "work.kind.checklist": "Checklist",
  "work.kind.task": "Attività",
  "work.due": "Scadenza",
  "work.trip": "Viaggio",
  "booking.stage": "Fase",
  "booking.moveTo": "Sposta a",
  "booking.save": "Salva",
  "booking.supplier": "Fornitore",
  "booking.dates": "Date",
  "booking.note": "Nota",
  "booking.updates": "Aggiornamenti",
  "booking.openInSalesforce": "Apri in Salesforce",
  "booking.knowBeforeYouBook": "Da sapere prima di prenotare",
  "checklist.markDone": "Segna come fatto",
};

export type Locale = "en" | "it";

export function t(locale: Locale, key: MessageKey): string {
  return (locale === "it" ? it[key] : undefined) ?? en[key];
}
