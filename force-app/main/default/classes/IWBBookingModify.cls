/**
 * Modify (docs/spec-tasks.md section C, Dec 11 2026): when a booking moves to Modify, the trip
 * owner gets a Task on the booking saying it is being modified, with what changed.
 *
 * The team app asks the booker for "what changed" and writes it into the Note as a line starting
 * "Modify:" in the same save as the stage; the Task quotes that line (or the whole note if there
 * is no such line). The Task is best effort: it never blocks the booking's own save.
 */
public without sharing class IWBBookingModify {
    public static final String MARKER = 'Modify:';

    /** Supplier Booking after update. */
    public static void notifyOwners(List<sugati__Supplier_Booking__c> newList, Map<Id, sugati__Supplier_Booking__c> oldMap) {
        Map<Id, sugati__Supplier_Booking__c> modified = new Map<Id, sugati__Supplier_Booking__c>();
        for (sugati__Supplier_Booking__c line : newList) {
            sugati__Supplier_Booking__c before = oldMap.get(line.Id);
            if (before == null || line.Booking_Stage__c != 'Modify' || before.Booking_Stage__c == 'Modify') continue;
            if (line.sugati__SB_Opportunity__c != null) modified.put(line.Id, line);
        }
        if (modified.isEmpty()) return;

        Set<Id> tripIds = new Set<Id>();
        for (sugati__Supplier_Booking__c line : modified.values()) tripIds.add(line.sugati__SB_Opportunity__c);
        Map<Id, Opportunity> trips = new Map<Id, Opportunity>([
            SELECT Id, Name, OwnerId, Owner.IsActive FROM Opportunity WHERE Id IN :tripIds
        ]);

        List<Task> tasks = new List<Task>();
        for (sugati__Supplier_Booking__c line : [
            SELECT Id, Name, Task_Title__c, sugati__SB_Itinerary_Title__c, Booking_Note__c, sugati__SB_Opportunity__c,
                   Booking_Assignee__r.Name
            FROM sugati__Supplier_Booking__c WHERE Id IN :modified.keySet()
        ]) {
            Opportunity trip = trips.get(line.sugati__SB_Opportunity__c);
            if (trip == null || trip.Owner == null || !trip.Owner.IsActive) continue;
            String title = line.Task_Title__c != null ? line.Task_Title__c : (line.sugati__SB_Itinerary_Title__c != null ? line.sugati__SB_Itinerary_Title__c : line.Name);
            String who = line.Booking_Assignee__r != null ? line.Booking_Assignee__r.Name : UserInfo.getName();
            tasks.add(new Task(
                WhatId = line.Id,
                OwnerId = trip.OwnerId,
                Subject = ('Booking being modified: ' + title).left(255),
                Description = trip.Name + '\n' + who + '\n' + whatChanged(line.Booking_Note__c),
                ActivityDate = Date.today()
            ));
        }
        if (tasks.isEmpty()) return;
        Database.SaveResult[] results = Database.insert(tasks, false);
        for (Database.SaveResult result : results) {
            if (!result.isSuccess()) System.debug(LoggingLevel.ERROR, 'IWBBookingModify: ' + result.getErrors()[0].getMessage());
        }
    }

    /** The last "Modify:" line of the note, else the note itself. */
    @TestVisible static String whatChanged(String note) {
        if (String.isBlank(note)) return '';
        String found = null;
        for (String line : note.split('\n')) {
            Integer at = line.lastIndexOf(MARKER);
            if (at >= 0) found = line.substring(at).trim();
        }
        return found != null ? found : note;
    }
}
