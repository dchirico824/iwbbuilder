/**
 * Italian strings (decision #5).
 *
 * The Italian team are the people reading My Work and the traveller flags all day, so these
 * are the first strings worth translating. Anything not yet translated falls back to English
 * through `strings()`, so this file can be filled in gradually rather than all at once.
 *
 * Reviewed by a native speaker before go-live — the booking vocabulary in particular
 * ("prenotazione" vs "conferma") should match what the team actually says.
 */

import type { Strings } from './en'

export const it: Strings = {
  app: {
    name: 'IWB Team',
  },
  nav: {
    myWork: 'Il mio lavoro',
    trips: 'Viaggi',
    signOut: 'Esci',
  },
  trips: {
    title: 'Viaggi',
    searchPlaceholder: 'Cerca viaggi per nome',
    search: 'Cerca',
    name: 'Viaggio',
    stage: 'Fase',
    departure: 'Partenza',
    empty: 'Nessun viaggio trovato.',
    recentHint: 'I 50 viaggi modificati più di recente.',
    resultsHint: (q: string) => `Viaggi che corrispondono a “${q}”.`,
    templatesTitle: 'Template attivi',
    nights: (n: number) => `${n} notti`,
  },
  myWork: {
    title: 'Il mio lavoro',
    empty: 'Nessuna attività assegnata al momento.',
    researchTitle: 'Ricerca',
    researchEmpty: 'Nessuna riga segnalata per la ricerca.',
    researchHint: 'Segnalate dal trip builder prima della firma del contratto.',
    countLabel: (n: number) => `${n} prenotazion${n === 1 ? 'e' : 'i'}`,
  },
  buckets: {
    overdue: 'In ritardo',
    today: 'Scadenza oggi',
    thisWeek: 'Prossimi 7 giorni',
    later: 'Più avanti',
    noDate: 'Senza scadenza',
  },
  booking: {
    stage: 'Fase',
    dueDate: 'Scadenza',
    noDueDate: 'Nessuna scadenza',
    supplier: 'Fornitore',
    trip: 'Viaggio',
    serviceDate: 'Data del servizio',
    note: 'Nota',
    notePlaceholder: 'Nota interna per questa prenotazione',
    contact: 'Contatto fornitore',
    finalDetails: 'Dettagli finali',
    needsResearch: 'Richiede ricerca',
    save: 'Salva',
    saving: 'Salvataggio…',
    dueDateOwnedBySalesforce: 'Impostata automaticamente in base alla fase',
  },
  auth: {
    signIn: 'Accedi con Salesforce',
    signInGoogle: 'Accedi con Google',
    signInHelp: 'Usa il tuo account @italywithbella.com.',
    noAccess:
      'Accesso riuscito, ma non hai i permessi per i dati Salesforce. Chiedi a un amministratore il permission set IWB Team App Access.',
    wrongDomain: 'Accedi con il tuo account @italywithbella.com.',
    generic: "L'accesso non è andato a buon fine. Riprova.",
  },
  trip: {
    tabs: {
      build: 'Costruisci',
      bookings: 'Prenotazioni',
      checklist: 'Checklist',
      travelers: 'Viaggiatori',
      preview: 'Anteprima',
    },
    notFound: 'Viaggio non trovato.',
    nights: (n: number) => `${n} nott${n === 1 ? 'e' : 'i'}`,
    pax: (n: number) => `${n} viaggiator${n === 1 ? 'e' : 'i'}`,
    departs: 'Partenza',
    reference: 'Rif.',
    deadlineAlerts: 'Avvisi di scadenza',
    noDeadlineAlerts: 'Nessun avviso di scadenza.',
    affected: (n: number) => `${n} prenotazion${n === 1 ? 'e' : 'i'}`,
  },
  bookings: {
    title: 'Prenotazioni',
    empty: 'Nessuna prenotazione su questo viaggio.',
    component: 'Componente',
    assignee: 'Assegnato a',
    unassigned: 'Non assegnato',
    research: 'Ricerca',
    researchOn: 'Segnalato per la ricerca',
    researchOff: 'Segnala per la ricerca',
  },
  checklist: {
    title: 'Checklist',
    empty: 'Nessun elemento in checklist per questo viaggio.',
    done: 'Completato',
    open: 'Da fare',
    owner: 'Responsabile',
    unowned: 'Nessuno',
  },
  travelers: {
    title: 'Viaggiatori',
    empty: 'Nessun viaggiatore su questo viaggio.',
    lead: 'Capogruppo',
    dob: 'Data di nascita',
    noDob: 'Mancante',
    age: 'Età alla partenza',
    nationality: 'Nazionalità',
    occupancy: 'Tipo',
    dobWarning: 'Biglietti e treni richiedono la data di nascita.',
  },
  travelerFlags: {
    label: 'Note sui viaggiatori',
    none: 'Nessuna nota sui viaggiatori.',
    names: {
      Mobility: 'Mobilità / accessibilità',
      Dietary: 'Alimentazione',
      Kids: 'Bambini / neonati',
      Older: 'Viaggiatori anziani',
      Nervous: 'Viaggiatore ansioso',
      FirstTime: 'Prima volta in Italia',
      Celebration: 'Occasione speciale',
      VIP: 'Cliente di ritorno / VIP',
    },
  },
  errors: {
    notFound: 'Prenotazione non trovata.',
    saveFailed: 'Non è stato possibile salvare la modifica.',
  },
}
