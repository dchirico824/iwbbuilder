/**
 * Cancellation (docs/spec-tasks.md section H, Dec 11 2026). When Supplier Bookings become
 * Cancelled (sugati__SB_Booking_Status__c), Salesforce tells the people who act next:
 *
 *  - the trip owner gets one Task per trip to handle the client refund, listing each cancelled
 *    line with its supplier cancellation amount (sugati__SB_Cancellation_Amt__c) and reason;
 *  - each booker holding cancelled lines (other than the person who cancelled them) gets one
 *    Task per trip to handle the supplier side (whole-trip cancellation by liaison or owners).
 *
 * The reason is the last "Cancelled:" line of Booking_Note__c, which the team app writes in the
 * same save. Best effort: Tasks never block the cancellation itself.
 */
public without sharing class IWBBookingCancel {
    public static final String STATUS = 'Cancelled';
    public static final String MARKER = 'Cancelled:';

    /** Supplier Booking after update. */
    public static void notify(List<sugati__Supplier_Booking__c> newList, Map<Id, sugati__Supplier_Booking__c> oldMap) {
        Set<Id> cancelled = new Set<Id>();
        for (sugati__Supplier_Booking__c line : newList) {
            sugati__Supplier_Booking__c before = oldMap.get(line.Id);
            if (before != null && line.sugati__SB_Booking_Status__c == STATUS && before.sugati__SB_Booking_Status__c != STATUS && line.sugati__SB_Opportunity__c != null) {
                cancelled.add(line.Id);
            }
        }
        if (cancelled.isEmpty()) return;

        Map<Id, List<sugati__Supplier_Booking__c>> byTrip = new Map<Id, List<sugati__Supplier_Booking__c>>();
        for (sugati__Supplier_Booking__c line : [
            SELECT Id, Name, Task_Title__c, sugati__SB_Itinerary_Title__c, Booking_Note__c, sugati__SB_Cancellation_Amt__c,
                   sugati__SB_Opportunity__c, Booking_Assignee__c, Booking_Assignee__r.IsActive
            FROM sugati__Supplier_Booking__c WHERE Id IN :cancelled
        ]) {
            if (!byTrip.containsKey(line.sugati__SB_Opportunity__c)) byTrip.put(line.sugati__SB_Opportunity__c, new List<sugati__Supplier_Booking__c>());
            byTrip.get(line.sugati__SB_Opportunity__c).add(line);
        }
        Map<Id, Opportunity> trips = new Map<Id, Opportunity>([SELECT Id, Name, OwnerId, Owner.IsActive FROM Opportunity WHERE Id IN :byTrip.keySet()]);

        List<Task> tasks = new List<Task>();
        for (Id tripId : byTrip.keySet()) {
            Opportunity trip = trips.get(tripId);
            List<sugati__Supplier_Booking__c> lines = byTrip.get(tripId);
            List<String> all = new List<String>();
            Map<Id, List<String>> perBooker = new Map<Id, List<String>>();
            for (sugati__Supplier_Booking__c line : lines) {
                String text = describe(line);
                all.add(text);
                if (line.Booking_Assignee__c != null && line.Booking_Assignee__c != UserInfo.getUserId() && line.Booking_Assignee__r.IsActive) {
                    if (!perBooker.containsKey(line.Booking_Assignee__c)) perBooker.put(line.Booking_Assignee__c, new List<String>());
                    perBooker.get(line.Booking_Assignee__c).add(text);
                }
            }
            if (trip != null && trip.Owner.IsActive) {
                tasks.add(new Task(
                    WhatId = tripId,
                    OwnerId = trip.OwnerId,
                    Subject = ('Client refund: ' + lines.size() + (lines.size() == 1 ? ' booking' : ' bookings') + ' cancelled on ' + trip.Name).left(255),
                    Description = String.join(all, '\n'),
                    ActivityDate = Date.today(),
                    Status = 'Not Started'
                ));
            }
            for (Id booker : perBooker.keySet()) {
                tasks.add(new Task(
                    WhatId = tripId,
                    OwnerId = booker,
                    Subject = ('Supplier cancellation: ' + (trip != null ? trip.Name : 'trip')).left(255),
                    Description = String.join(perBooker.get(booker), '\n'),
                    ActivityDate = Date.today(),
                    Status = 'Not Started'
                ));
            }
        }
        if (tasks.isEmpty()) return;
        for (Database.SaveResult result : Database.insert(tasks, false)) {
            if (!result.isSuccess()) System.debug(LoggingLevel.ERROR, 'IWBBookingCancel: ' + result.getErrors()[0].getMessage());
        }
    }

    @TestVisible static String describe(sugati__Supplier_Booking__c line) {
        String title = line.Task_Title__c != null ? line.Task_Title__c : (line.sugati__SB_Itinerary_Title__c != null ? line.sugati__SB_Itinerary_Title__c : line.Name);
        String text = title;
        if (line.sugati__SB_Cancellation_Amt__c != null) text += ' | supplier cancellation ' + line.sugati__SB_Cancellation_Amt__c.setScale(2);
        String reason = reason(line.Booking_Note__c);
        if (reason != null) text += ' | ' + reason;
        return text;
    }

    @TestVisible static String reason(String note) {
        if (String.isBlank(note)) return null;
        Integer at = note.lastIndexOf(MARKER);
        return at < 0 ? null : note.substring(at).trim();
    }
}
