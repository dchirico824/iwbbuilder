/**
 * English strings. Italian follows (decision #5: every UI string goes through i18n from
 * day one, EN first, IT later).
 *
 * The Italian team are the primary users of the My Work screens, so these are the strings
 * most likely to need translating first. Keys are grouped by screen.
 */

export const en = {
  app: {
    name: 'IWB Team',
  },
  nav: {
    myWork: 'My Work',
    trips: 'Trips',
    signOut: 'Sign out',
  },
  trips: {
    title: 'Trips',
    searchPlaceholder: 'Search trips by name',
    search: 'Search',
    name: 'Trip',
    stage: 'Stage',
    departure: 'Departure',
    empty: 'No trips found.',
    recentHint: 'The 50 most recently changed trips.',
    resultsHint: (q: string) => `Trips matching “${q}”.`,
    templatesTitle: 'Live templates',
    nights: (n: number) => `${n} nights`,
  },
  myWork: {
    title: 'My Work',
    empty: 'Nothing assigned to you right now.',
    researchTitle: 'Research',
    researchEmpty: 'No lines flagged for research.',
    researchHint: 'Flagged by the trip builder before the contract is signed.',
    countLabel: (n: number) => `${n} booking${n === 1 ? '' : 's'}`,
  },
  buckets: {
    overdue: 'Overdue',
    today: 'Due today',
    thisWeek: 'Next 7 days',
    later: 'Later',
    noDate: 'No due date',
  },
  booking: {
    stage: 'Stage',
    dueDate: 'Due',
    noDueDate: 'No due date',
    supplier: 'Supplier',
    trip: 'Trip',
    serviceDate: 'Service date',
    note: 'Note',
    notePlaceholder: 'Internal note for this booking',
    contact: 'Supplier contact',
    finalDetails: 'Final details',
    needsResearch: 'Needs research',
    save: 'Save',
    saving: 'Saving…',
    // The due date is deliberately read-only: a Salesforce Flow owns it (decision #4).
    dueDateOwnedBySalesforce: 'Set automatically from the stage',
  },
  auth: {
    signIn: 'Sign in with Salesforce',
    signInGoogle: 'Sign in with Google',
    signInHelp: 'Use your @italywithbella.com account.',
    noAccess:
      'You signed in, but you do not have access to Salesforce data. Ask an admin for the IWB Team App Access permission set.',
    wrongDomain: 'Sign in with your @italywithbella.com account.',
    generic: 'Sign-in did not complete. Try again.',
  },
  trip: {
    tabs: {
      build: 'Build',
      bookings: 'Bookings',
      checklist: 'Checklist',
      travelers: 'Travelers',
      preview: 'Preview',
    },
    notFound: 'That trip could not be found.',
    nights: (n: number) => `${n} night${n === 1 ? '' : 's'}`,
    pax: (n: number) => `${n} traveller${n === 1 ? '' : 's'}`,
    departs: 'Departs',
    reference: 'Ref',
    deadlineAlerts: 'Deadline alerts',
    noDeadlineAlerts: 'No deadline alerts.',
    affected: (n: number) => `${n} booking${n === 1 ? '' : 's'}`,
  },
  bookings: {
    title: 'Bookings',
    empty: 'No bookings on this trip yet.',
    component: 'Component',
    assignee: 'Assigned to',
    unassigned: 'Unassigned',
    research: 'Research',
    researchOn: 'Flagged for research',
    researchOff: 'Flag for research',
  },
  checklist: {
    title: 'Checklist',
    empty: 'No checklist items on this trip.',
    done: 'Done',
    open: 'Open',
    owner: 'Owner',
    unowned: 'Nobody',
  },
  travelers: {
    title: 'Travelers',
    empty: 'No travellers on this trip yet.',
    lead: 'Lead',
    dob: 'Date of birth',
    noDob: 'Missing',
    age: 'Age at departure',
    nationality: 'Nationality',
    occupancy: 'Type',
    dobWarning: 'Tickets and trains need a date of birth.',
  },
  travelerFlags: {
    label: 'Traveler flags',
    none: 'No traveler flags.',
    // Keyed by IWB_Traveler_Flag__mdt.Translation_Key__c. A key missing here falls back to
    // the Label__c on the config row, so a newly added flag is never blank.
    names: {
      Mobility: 'Mobility / accessibility',
      Dietary: 'Dietary',
      Kids: 'Kids / infant',
      Older: 'Older travelers',
      Nervous: 'Nervous traveler',
      FirstTime: 'First time in Italy',
      Celebration: 'Celebration',
      VIP: 'Repeat / VIP',
    } as Record<string, string>,
  },
  errors: {
    notFound: 'That booking could not be found.',
    saveFailed: 'That change could not be saved.',
  },
}

// Deliberately not `as const`: with literal types, every Italian string would be a type
// error against its English counterpart. Keys are still checked; only the values widen.
export type Strings = typeof en
