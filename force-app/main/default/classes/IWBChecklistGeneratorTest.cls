@IsTest
private class IWBChecklistGeneratorTest {
    static sugati__Question__c template(Id category, String name, String stage, String basis, Integer offset, Id userId, String options) {
        return new sugati__Question__c(
            sugati__Q_Category__c = category,
            sugati__Q_Question_Name__c = name,
            sugati__Q_Stage__c = stage,
            sugati__Q_Due_Date_Based_On__c = basis,
            sugati__Q_Due_Date__c = offset,
            sugati__S_Q_Assign_to_user__c = userId,
            sugati__S_Q_Assign_to_Opportunity_Owner__c = userId == null,
            sugati__Q_Options__c = options,
            sugati__Q_Related_To__c = 'Opportunity',
            sugati__Q_Type__c = 'Checkbox',
            sugati__Q_Task__c = true,
            sugati__Is_Active__c = true
        );
    }

    @TestSetup
    static void setup() {
        sugati__HE_Question_Categories__c category = new sugati__HE_Question_Categories__c(Name = IWBChecklistGenerator.CATEGORY);
        insert category;
        sugati__HE_Question_Categories__c other = new sugati__HE_Question_Categories__c(Name = 'Trip Details');
        insert other;
        Id me = UserInfo.getUserId();
        List<sugati__Question__c> templates = new List<sugati__Question__c>{
            template(category.Id, 'QA traveler details complete', 'Booked', 'Booked Date', 7, null, null),
            template(category.Id, 'QA insurance reminder', 'Booked', 'Booked Date', 1, me, null),
            template(category.Id, 'QA collect client-booked items', 'Booked', 'Departure Date', -60, null, null),
            template(category.Id, 'QA close out', 'Booked', 'Return Date', 14, null, null),
            template(category.Id, 'QA restaurant choices', 'Booked', 'Departure Date', -50, null, 'IWB-IF: restaurant'),
            template(category.Id, 'QA rental car docs', 'Booked', 'Departure Date', -30, null, 'IWB-IF: car hire'),
            template(category.Id, 'QA heights and weights', 'Booked', 'Departure Date', -30, null, 'IWB-IF: bike or balloon'),
            template(category.Id, 'QA review proposal', 'Quote', null, 2, me, null)
        };
        sugati__Question__c inactive = template(category.Id, 'QA dropped item', 'Booked', 'Booked Date', 1, null, null);
        inactive.sugati__Is_Active__c = false;
        templates.add(inactive);
        templates.add(template(other.Id, 'QA not a checklist item', 'Booked', 'Booked Date', 1, null, null));
        insert templates;

        Account account = new Account(Name = 'Checklist QA');
        insert account;
        Opportunity trip = new Opportunity(
            Name = 'TEST- Checklist QA',
            AccountId = account.Id,
            StageName = 'Itinerary Sent',
            CloseDate = Date.today(),
            sugati__O_Departure_Date__c = Date.today().addDays(120),
            sugati__O_Return_Date__c = Date.today().addDays(130)
        );
        insert trip;
        Id dinner = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Dinner_Reservation').getRecordTypeId();
        insert new sugati__Supplier_Booking__c(RecordTypeId = dinner, sugati__SB_Opportunity__c = trip.Id, sugati__SB_Itinerary_Title__c = 'Dinner QA');
    }

    static Opportunity trip() {
        return [SELECT Id, OwnerId, StageName FROM Opportunity WHERE Name = 'TEST- Checklist QA' LIMIT 1];
    }

    static Map<String, sugati__Checklist_Item__c> items(Id tripId) {
        Map<String, sugati__Checklist_Item__c> byName = new Map<String, sugati__Checklist_Item__c>();
        for (sugati__Checklist_Item__c item : [
            SELECT sugati__CLI_Question__r.sugati__Q_Question_Name__c, sugati__CLI_User__c, sugati__CLI_Calculated_Due_Date__c,
                sugati__CLI_Due_Date_Offset__c, sugati__CLI_Task_Status__c, sugati__CLI_Complete__c
            FROM sugati__Checklist_Item__c
            WHERE sugati__CLI_Opportunity__c = :tripId
        ]) {
            byName.put(item.sugati__CLI_Question__r.sugati__Q_Question_Name__c, item);
        }
        return byName;
    }

    @IsTest
    static void contractSignedCreatesBookedItemsWithOwnersDueDatesAndConditions() {
        Opportunity t = trip();
        Test.startTest();
        update new Opportunity(Id = t.Id, StageName = 'Contract Signed');
        Test.stopTest();

        Opportunity after = [SELECT OwnerId, sugati__O_Booking_Date__c, sugati__O_Departure_Date__c, sugati__O_Return_Date__c FROM Opportunity WHERE Id = :t.Id];
        Date booked = after.sugati__O_Booking_Date__c != null ? after.sugati__O_Booking_Date__c : Date.today();
        Map<String, sugati__Checklist_Item__c> created = items(t.Id);
        // 4 always + the restaurant item (the trip has a dinner reservation); not car hire, bike, inactive, other category or Quote.
        System.assertEquals(
            new Set<String>{ 'QA traveler details complete', 'QA insurance reminder', 'QA collect client-booked items', 'QA close out', 'QA restaurant choices' },
            created.keySet()
        );
        System.assertEquals(after.OwnerId, created.get('QA traveler details complete').sugati__CLI_User__c, 'Trip owner by default');
        System.assertEquals(UserInfo.getUserId(), created.get('QA insurance reminder').sugati__CLI_User__c, 'Named user');
        System.assertEquals(booked.addDays(7), created.get('QA traveler details complete').sugati__CLI_Calculated_Due_Date__c);
        System.assertEquals(after.sugati__O_Departure_Date__c.addDays(-60), created.get('QA collect client-booked items').sugati__CLI_Calculated_Due_Date__c);
        System.assertEquals(after.sugati__O_Return_Date__c.addDays(14), created.get('QA close out').sugati__CLI_Calculated_Due_Date__c);
        System.assertEquals(-60, created.get('QA collect client-booked items').sugati__CLI_Due_Date_Offset__c);
        System.assertEquals('Assigned', created.get('QA close out').sugati__CLI_Task_Status__c);
        System.assertEquals(false, created.get('QA close out').sugati__CLI_Complete__c);
    }

    @IsTest
    static void itineraryApprovedCreatesTheQuoteReview() {
        Opportunity t = trip();
        Test.startTest();
        update new Opportunity(Id = t.Id, StageName = 'Itinerary Approved');
        Test.stopTest();
        Map<String, sugati__Checklist_Item__c> created = items(t.Id);
        System.assertEquals(new Set<String>{ 'QA review proposal' }, created.keySet());
        System.assertEquals(Date.today().addDays(2), created.get('QA review proposal').sugati__CLI_Calculated_Due_Date__c);
    }

    @IsTest
    static void runsOnceAndOnlyOnTheStageChange() {
        Opportunity t = trip();
        update new Opportunity(Id = t.Id, StageName = 'Contract Signed');
        Integer first = [SELECT count() FROM sugati__Checklist_Item__c WHERE sugati__CLI_Opportunity__c = :t.Id];
        // Saving again at the same stage creates nothing; generating again skips templates already there.
        update new Opportunity(Id = t.Id, Description = 'edited');
        System.assertEquals(0, IWBChecklistGenerator.generate(new Set<Id>{ t.Id }, 'Booked'));
        System.assertEquals(first, [SELECT count() FROM sugati__Checklist_Item__c WHERE sugati__CLI_Opportunity__c = :t.Id]);
    }

    @IsTest
    static void conditionsFromTheTripsLines() {
        Opportunity t = trip();
        Id carHire = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Car_Hire').getRecordTypeId();
        Id excursion = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Excursion').getRecordTypeId();
        insert new List<sugati__Supplier_Booking__c>{
            new sugati__Supplier_Booking__c(RecordTypeId = carHire, sugati__SB_Opportunity__c = t.Id, sugati__SB_Itinerary_Title__c = 'Rental car'),
            new sugati__Supplier_Booking__c(RecordTypeId = excursion, sugati__SB_Opportunity__c = t.Id, sugati__SB_Itinerary_Title__c = 'Hot-air Balloon over Tuscany')
        };
        Set<String> has = IWBChecklistGenerator.conditionsFor(new Set<Id>{ t.Id }).get(t.Id);
        System.assertEquals(new Set<String>{ 'restaurant', 'car hire', 'bike or balloon' }, has);
        System.assertEquals('car hire', IWBChecklistGenerator.conditionOf(' iwb-if: Car Hire '));
        System.assertEquals(null, IWBChecklistGenerator.conditionOf('Yes;No'));
        System.assertEquals(null, IWBChecklistGenerator.conditionOf(null));
    }

    @IsTest
    static void dueDateWithoutTheTripsDateIsBlank() {
        Opportunity noDates = new Opportunity(Name = 'x', StageName = 'Enquiry', CloseDate = Date.today());
        Date today = Date.newInstance(2027, 1, 10);
        System.assertEquals(null, IWBChecklistGenerator.dueDate('Departure Date', -60, noDates, today));
        System.assertEquals(today.addDays(1), IWBChecklistGenerator.dueDate('Booked Date', 1, noDates, today));
        System.assertEquals(today.addDays(2), IWBChecklistGenerator.dueDate(null, 2, noDates, today));
    }

    @IsTest
    static void aFailureNeverBlocksTheStageChange() {
        Opportunity t = trip();
        Test.startTest();
        IWBChecklistGenerator.reportFailure(new Set<Id>{ t.Id }, new DmlException('boom'));
        Test.stopTest();
        System.assertEquals(1, [SELECT count() FROM Task WHERE WhatId = :t.Id AND Subject LIKE 'Checklist items could not be created%']);
    }
}
