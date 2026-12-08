import { SfClient, soqlString } from "./salesforce/client";

/** Booking_Stage__c values in workflow order (live picklist, docs/spec-tasks.md). */
export const BOOKING_STAGES = [
  "Research",
  "Book",
  "Pay Deposit",
  "Complete Payment",
  "Confirm",
  "Final Details",
  "Booking Complete",
  "Waiting on Client",
  "Waiting on Partner",
  "On Hold",
  "Modify",
] as const;
export type BookingStage = (typeof BOOKING_STAGES)[number];
export const BLOCKED_STAGES: BookingStage[] = ["Waiting on Client", "Waiting on Partner", "On Hold"];

export type WorkKind = "booking" | "checklist" | "task";

export interface WorkItem {
  kind: WorkKind;
  id: string;
  title: string;
  due: string | null; // YYYY-MM-DD
  tripId: string | null;
  tripName: string | null;
  stage?: string | null;
  blocked?: boolean;
}

export type WorkGroup = "overdue" | "today" | "week" | "later" | "noDate";
export const GROUP_ORDER: WorkGroup[] = ["overdue", "today", "week", "later", "noDate"];

/** Today's date (YYYY-MM-DD) in a timezone — the booking team works on Rome time. */
export function todayIn(timeZone = "Europe/Rome", now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function groupFor(due: string | null, today: string): WorkGroup {
  if (!due) return "noDate";
  if (due < today) return "overdue";
  if (due === today) return "today";
  if (due <= addDays(today, 7)) return "week";
  return "later";
}

export function groupWork(items: WorkItem[], today: string): Record<WorkGroup, WorkItem[]> {
  const out: Record<WorkGroup, WorkItem[]> = { overdue: [], today: [], week: [], later: [], noDate: [] };
  for (const it of items) out[groupFor(it.due, today)].push(it);
  for (const g of GROUP_ORDER) out[g].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title));
  return out;
}

interface BookingRow {
  Id: string;
  Name: string;
  Booking_Stage__c: string | null;
  Booking_Action_By__c: string | null;
  Task_Title__c: string | null;
  sugati__SB_Component_Name__c: string | null;
  sugati__SB_Opportunity__c: string | null;
  sugati__SB_Opportunity__r: { Name: string } | null;
  sugati__SB_Supplier__r: { Name: string } | null;
}
interface ChecklistRow {
  Id: string;
  sugati__CLI_Question_Name__c: string | null;
  sugati__CLI_Calculated_Due_Date__c: string | null;
  sugati__CLI_Opportunity__c: string | null;
  sugati__CLI_Opportunity__r: { Name: string } | null;
}
interface TaskRow {
  Id: string;
  Subject: string | null;
  ActivityDate: string | null;
  WhatId: string | null;
  What: { Name: string } | null;
}

/** Everything assigned to one user: open bookings, open checklist items, open ad hoc Tasks. */
export async function loadMyWork(sf: SfClient, userId: string): Promise<WorkItem[]> {
  const uid = soqlString(userId);
  const [bookings, checklist, tasks] = await Promise.all([
    sf.query<BookingRow>(
      `SELECT Id, Name, Booking_Stage__c, Booking_Action_By__c, Task_Title__c, sugati__SB_Component_Name__c,
              sugati__SB_Opportunity__c, sugati__SB_Opportunity__r.Name, sugati__SB_Supplier__r.Name
         FROM sugati__Supplier_Booking__c
        WHERE Booking_Assignee__c = ${uid}
          AND Booking_Stage__c != 'Booking Complete'
          AND sugati__SB_Booking_Status__c != 'Cancelled'
        ORDER BY Booking_Action_By__c NULLS LAST LIMIT 500`,
    ),
    sf.query<ChecklistRow>(
      `SELECT Id, sugati__CLI_Question_Name__c, sugati__CLI_Calculated_Due_Date__c,
              sugati__CLI_Opportunity__c, sugati__CLI_Opportunity__r.Name
         FROM sugati__Checklist_Item__c
        WHERE sugati__CLI_User__c = ${uid} AND sugati__CLI_Complete__c = false
        LIMIT 500`,
    ),
    sf.query<TaskRow>(
      `SELECT Id, Subject, ActivityDate, WhatId, What.Name FROM Task
        WHERE OwnerId = ${uid} AND IsClosed = false LIMIT 500`,
    ),
  ]);

  return [
    ...bookings.map<WorkItem>((b) => ({
      kind: "booking",
      id: b.Id,
      title:
        b.Task_Title__c ||
        [b.sugati__SB_Component_Name__c, b.sugati__SB_Supplier__r?.Name].filter(Boolean).join(" · ") ||
        b.Name,
      due: b.Booking_Action_By__c,
      tripId: b.sugati__SB_Opportunity__c,
      tripName: b.sugati__SB_Opportunity__r?.Name ?? null,
      stage: b.Booking_Stage__c,
      blocked: BLOCKED_STAGES.includes(b.Booking_Stage__c as BookingStage),
    })),
    ...checklist.map<WorkItem>((c) => ({
      kind: "checklist",
      id: c.Id,
      title: c.sugati__CLI_Question_Name__c ?? "Checklist item",
      due: c.sugati__CLI_Calculated_Due_Date__c,
      tripId: c.sugati__CLI_Opportunity__c,
      tripName: c.sugati__CLI_Opportunity__r?.Name ?? null,
    })),
    ...tasks.map<WorkItem>((t) => ({
      kind: "task",
      id: t.Id,
      title: t.Subject ?? "Task",
      due: t.ActivityDate,
      tripId: t.WhatId,
      tripName: t.What?.Name ?? null,
    })),
  ];
}

export interface BookingDetail {
  Id: string;
  Name: string;
  Booking_Stage__c: string | null;
  Booking_Action_By__c: string | null;
  Booking_Note__c: string | null;
  Task_Title__c: string | null;
  Task_Log__c: string | null;
  Supplier_Contact_Details__c: string | null;
  sugati__SB_From_Date__c: string | null;
  sugati__SB_To_Date__c: string | null;
  sugati__SB_Component_Name__c: string | null;
  sugati__SB_Opportunity__c: string | null;
  sugati__SB_Opportunity__r: { Name: string } | null;
  sugati__SB_Supplier__r: { Name: string } | null;
}

export async function loadBooking(sf: SfClient, id: string): Promise<BookingDetail | null> {
  const [b] = await sf.query<BookingDetail>(
    `SELECT Id, Name, Booking_Stage__c, Booking_Action_By__c, Booking_Note__c, Task_Title__c, Task_Log__c,
            Supplier_Contact_Details__c, sugati__SB_From_Date__c, sugati__SB_To_Date__c, sugati__SB_Component_Name__c,
            sugati__SB_Opportunity__c, sugati__SB_Opportunity__r.Name, sugati__SB_Supplier__r.Name
       FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(id)}`,
  );
  return b ?? null;
}
