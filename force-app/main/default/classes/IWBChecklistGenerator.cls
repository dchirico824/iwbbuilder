/**
 * Creates a trip's checklist items when it reaches the right stage (Peter's assessment, Dec 10 2026;
 * docs/checklist.md). Sugati does not create checklist items from its templates on its own.
 *
 * Templates are Sugati's checklist Questions (sugati__Question__c, category "Checklist Item"). What
 * each one does is edited on the Question in Salesforce, no deploy needed:
 *   Active (sugati__Is_Active__c)            - only active templates are generated
 *   Stage (sugati__Q_Stage__c)               - Booked: at Contract Signed; Quote: at Itinerary Approved
 *   Due Date Based On + Due Date             - Booked / Departure / Return date, plus that many days
 *                                              (blank: the day the stage is reached, plus the days)
 *   Assign to user / Assign to Opp. Owner    - a named person, else the trip owner
 *   Options (sugati__Q_Options__c)           - "IWB-IF: restaurant" | "IWB-IF: car hire" |
 *                                              "IWB-IF: bike or balloon": only when the trip has one
 *
 * Only on the stage change itself, never for trips already there; a template already on the trip is
 * skipped. A failure never blocks the stage change: the trip owner gets a Task instead.
 */
public without sharing class IWBChecklistGenerator {
    public static final String CATEGORY = 'Checklist Item';
    public static final String CONDITION_PREFIX = 'IWB-IF:';

    /** StageName entered -> the Question stage whose templates are generated. */
    public static final Map<String, String> STAGE_TEMPLATES = new Map<String, String>{
        'Contract Signed' => 'Booked',
        'Itinerary Approved' => 'Quote'
    };

    public static final Set<String> RESTAURANT_TYPES = new Set<String>{ 'Dinner_Reservation', 'Lunch_Reservation' };
    public static final Set<String> CAR_HIRE_TYPES = new Set<String>{ 'Car_Hire' };

    public static void handleAfterUpdate(List<Opportunity> newList, Map<Id, Opportunity> oldMap) {
        Map<String, Set<Id>> byStage = new Map<String, Set<Id>>();
        for (Opportunity trip : newList) {
            Opportunity before = oldMap.get(trip.Id);
            if (before == null || trip.StageName == before.StageName) continue;
            String templateStage = STAGE_TEMPLATES.get(trip.StageName);
            if (templateStage == null) continue;
            if (!byStage.containsKey(templateStage)) byStage.put(templateStage, new Set<Id>());
            byStage.get(templateStage).add(trip.Id);
        }
        for (String templateStage : byStage.keySet()) {
            Set<Id> tripIds = byStage.get(templateStage);
            try {
                generate(tripIds, templateStage);
            } catch (Exception e) {
                reportFailure(tripIds, e);
            }
        }
    }

    /** Creates the missing items for these trips; returns how many. */
    public static Integer generate(Set<Id> tripIds, String templateStage) {
        List<sugati__Question__c> templates = [
            SELECT Id, sugati__Q_Due_Date_Based_On__c, sugati__Q_Due_Date__c, sugati__S_Q_Assign_to_user__c, sugati__Q_Options__c
            FROM sugati__Question__c
            WHERE sugati__Is_Active__c = TRUE
              AND sugati__Q_Category__r.Name = :CATEGORY
              AND sugati__Q_Stage__c = :templateStage
              AND sugati__Q_Related_To__c = 'Opportunity'
            ORDER BY sugati__Q_Order__c NULLS LAST, Name
        ];
        if (templates.isEmpty() || tripIds.isEmpty()) return 0;

        List<Opportunity> trips = [
            SELECT Id, OwnerId, sugati__O_Booking_Date__c, sugati__O_Departure_Date__c, sugati__O_Return_Date__c
            FROM Opportunity
            WHERE Id IN :tripIds
        ];
        Set<String> existing = new Set<String>();
        for (sugati__Checklist_Item__c item : [
            SELECT sugati__CLI_Opportunity__c, sugati__CLI_Question__c
            FROM sugati__Checklist_Item__c
            WHERE sugati__CLI_Opportunity__c IN :tripIds
        ]) {
            existing.add(item.sugati__CLI_Opportunity__c + ':' + item.sugati__CLI_Question__c);
        }
        Map<Id, Set<String>> tripConditions = conditionsFor(tripIds);

        Date today = Date.today();
        List<sugati__Checklist_Item__c> items = new List<sugati__Checklist_Item__c>();
        for (Opportunity trip : trips) {
            for (sugati__Question__c template : templates) {
                if (existing.contains(trip.Id + ':' + template.Id)) continue;
                String condition = conditionOf(template.sugati__Q_Options__c);
                if (condition != null && !tripConditions.get(trip.Id).contains(condition)) continue;
                Integer offset = template.sugati__Q_Due_Date__c == null ? 0 : template.sugati__Q_Due_Date__c.intValue();
                items.add(
                    new sugati__Checklist_Item__c(
                        sugati__CLI_Opportunity__c = trip.Id,
                        sugati__CLI_Question__c = template.Id,
                        sugati__CLI_User__c = template.sugati__S_Q_Assign_to_user__c != null ? template.sugati__S_Q_Assign_to_user__c : trip.OwnerId,
                        sugati__CLI_Due_Date_Offset__c = offset,
                        sugati__CLI_Calculated_Due_Date__c = dueDate(template.sugati__Q_Due_Date_Based_On__c, offset, trip, today),
                        sugati__CLI_Task_Status__c = 'Assigned'
                    )
                );
            }
        }
        if (!items.isEmpty()) insert items;
        return items.size();
    }

    /** The item's due date: its basis date plus the offset; null when the trip lacks that date. */
    @TestVisible
    static Date dueDate(String basis, Integer offset, Opportunity trip, Date today) {
        Date base;
        if (basis == 'Booked Date') {
            base = trip.sugati__O_Booking_Date__c != null ? trip.sugati__O_Booking_Date__c : today;
        } else if (basis == 'Departure Date') {
            base = trip.sugati__O_Departure_Date__c;
        } else if (basis == 'Return Date') {
            base = trip.sugati__O_Return_Date__c;
        } else {
            base = today;
        }
        return base == null ? null : base.addDays(offset);
    }

    /** "IWB-IF: car hire" -> "car hire"; anything else -> null (always generated). */
    @TestVisible
    static String conditionOf(String options) {
        if (String.isBlank(options) || !options.trim().toUpperCase().startsWith(CONDITION_PREFIX)) return null;
        return options.trim().substring(CONDITION_PREFIX.length()).trim().toLowerCase();
    }

    /** What each trip has: restaurant bookings, a car hire, an e-bike or balloon tour. */
    @TestVisible
    static Map<Id, Set<String>> conditionsFor(Set<Id> tripIds) {
        Map<Id, Set<String>> result = new Map<Id, Set<String>>();
        for (Id tripId : tripIds) result.put(tripId, new Set<String>());
        for (sugati__Supplier_Booking__c line : [
            SELECT sugati__SB_Opportunity__c, RecordType.DeveloperName, sugati__SB_Itinerary_Title__c, sugati__SB_What_to_do__r.Name
            FROM sugati__Supplier_Booking__c
            WHERE sugati__SB_Opportunity__c IN :tripIds
        ]) {
            Set<String> has = result.get(line.sugati__SB_Opportunity__c);
            String type = line.RecordType == null ? null : line.RecordType.DeveloperName;
            if (RESTAURANT_TYPES.contains(type)) has.add('restaurant');
            if (CAR_HIRE_TYPES.contains(type)) has.add('car hire');
            String words = ((line.sugati__SB_Itinerary_Title__c == null ? '' : line.sugati__SB_Itinerary_Title__c) + ' ' +
                (line.sugati__SB_What_to_do__r == null || line.sugati__SB_What_to_do__r.Name == null ? '' : line.sugati__SB_What_to_do__r.Name)).toLowerCase();
            if (words.contains('bike') || words.contains('balloon')) has.add('bike or balloon');
        }
        return result;
    }

    /** Never block a stage change: tell the trip owner instead. */
    @TestVisible
    static void reportFailure(Set<Id> tripIds, Exception e) {
        List<Task> tasks = new List<Task>();
        for (Opportunity trip : [SELECT Id, OwnerId FROM Opportunity WHERE Id IN :tripIds]) {
            tasks.add(
                new Task(
                    WhatId = trip.Id,
                    OwnerId = trip.OwnerId,
                    Subject = 'Checklist items could not be created automatically. Please add them.',
                    Description = e.getMessage(),
                    ActivityDate = Date.today()
                )
            );
        }
        try {
            insert tasks;
        } catch (Exception ignored) {
            System.debug(LoggingLevel.ERROR, 'IWBChecklistGenerator: ' + e.getMessage());
        }
    }
}
