@IsTest
private class IWBBookingModifyTest {
    @TestSetup
    static void setup() {
        Account account = new Account(Name = 'Modify QA');
        insert account;
        insert new Opportunity(Name = 'TEST- Modify QA', AccountId = account.Id, StageName = 'Itinerary Approved', CloseDate = Date.today(), sugati__O_Departure_Date__c = Date.today().addDays(200));
        insert new sugati__Supplier__c(Name = 'QA Modify Supplier');
    }

    static sugati__Supplier_Booking__c line() {
        sugati__Supplier_Booking__c line = new sugati__Supplier_Booking__c(
            RecordTypeId = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Tour').getRecordTypeId(),
            sugati__SB_Opportunity__c = [SELECT Id FROM Opportunity WHERE Name = 'TEST- Modify QA' LIMIT 1].Id,
            sugati__SB_Supplier__c = [SELECT Id FROM sugati__Supplier__c WHERE Name = 'QA Modify Supplier' LIMIT 1].Id,
            sugati__SB_Itinerary_Title__c = 'QA modify tour',
            sugati__SB_From_Date__c = Date.today().addDays(150)
        );
        insert line;
        update new sugati__Supplier_Booking__c(Id = line.Id, Booking_Stage__c = 'Book');
        return line;
    }

    @IsTest
    static void ownerGetsATaskWithWhatChanged() {
        sugati__Supplier_Booking__c l = line();
        Test.startTest();
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Stage__c = 'Modify', Booking_Note__c = 'Window table\nModify: 4 people, not 2');
        Test.stopTest();
        List<Task> tasks = [SELECT Subject, Description, OwnerId, WhatId FROM Task WHERE WhatId = :l.Id];
        Assert.areEqual(1, tasks.size(), 'one Task');
        Assert.isTrue(tasks[0].Subject.startsWith('Booking being modified: '), tasks[0].Subject);
        Assert.isTrue(tasks[0].Description.contains('Modify: 4 people, not 2'), tasks[0].Description);
        Assert.areEqual([SELECT OwnerId FROM Opportunity WHERE Name = 'TEST- Modify QA'].OwnerId, tasks[0].OwnerId);
    }

    @IsTest
    static void noTaskForOtherMovesOrStayingInModify() {
        sugati__Supplier_Booking__c l = line();
        Test.startTest();
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Stage__c = 'Waiting on Partner');
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Stage__c = 'Modify');
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Note__c = 'edited while in Modify');
        Test.stopTest();
        Assert.areEqual(1, [SELECT COUNT() FROM Task WHERE WhatId = :l.Id], 'only the move into Modify');
    }

    @IsTest
    static void whatChangedPicksTheLastModifyLine() {
        Assert.areEqual('Modify: b', IWBBookingModify.whatChanged('x\nModify: a\nModify: b'));
        Assert.areEqual('just a note', IWBBookingModify.whatChanged('just a note'));
        Assert.areEqual('', IWBBookingModify.whatChanged(null));
    }
}
