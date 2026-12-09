/**
 * What the client asked for, for the Start step.
 *
 * The enquiry form's answers land as Holiday Question records on the trip, and the
 * IWB_Copy_Enquiry_Answers_to_Trip Flow copies four of them onto the Opportunity (cities,
 * travel dates, special occasion, state). Call notes are Sugati's Enquiry Note. Read-only.
 */

import { soqlString, type SalesforceClient } from './client'

export interface Enquiry {
  citiesRequested: string | null
  travelDates: string | null
  specialOccasion: string | null
  state: string | null
  budget: string | null
  enquiryNote: string | null
  description: string | null
  answers: Array<{ question: string; answer: string }>
}

export async function loadEnquiry(client: SalesforceClient, tripId: string): Promise<Enquiry> {
  const [[trip], answers] = await Promise.all([
    client.soql<Record<string, unknown>>(
      `SELECT O_Cities_Requested__c, O_Tentative_Travel_Dates__c, O_Special_Occasion__c, O_State__c,
         sugati__O_Budget__c, sugati__O_Enquiry_Note__c, Description
       FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
    ),
    client.soql<Record<string, unknown>>(
      `SELECT sugati__HQ_Question_F__c, Name, sugati__HQ_Answer__c, sugati__HQ_Other__c
       FROM sugati__Holiday_Question__c
       WHERE sugati__HQ_Opportunity__c = ${soqlString(tripId)}
       ORDER BY sugati__HQ_Order__c NULLS LAST, CreatedDate`,
    ),
  ])

  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
  return {
    citiesRequested: text(trip?.O_Cities_Requested__c),
    travelDates: text(trip?.O_Tentative_Travel_Dates__c),
    specialOccasion: text(trip?.O_Special_Occasion__c),
    state: text(trip?.O_State__c),
    budget: text(trip?.sugati__O_Budget__c),
    enquiryNote: text(trip?.sugati__O_Enquiry_Note__c),
    description: text(trip?.Description),
    answers: answers
      .map((row) => ({
        question: text(row.sugati__HQ_Question_F__c) ?? text(row.Name) ?? '',
        answer: [text(row.sugati__HQ_Answer__c), text(row.sugati__HQ_Other__c)].filter(Boolean).join(' — '),
      }))
      .filter((row) => row.answer),
  }
}
