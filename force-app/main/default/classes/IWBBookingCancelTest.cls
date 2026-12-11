@IsTest
private class IWBBookingCancelTest {
    static User booker() {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'System Administrator' LIMIT 1];
        User u = new User(Alias = 'cxl', Email = 'cxl@example.com', EmailEncodingKey = 'UTF-8', LastName = 'Booker Cxl', LanguageLocaleKey = 'en_US',
            LocaleSidKey = 'en_US', ProfileId = p.Id, TimeZoneSidKey = 'Europe/Rome', Username = 'cxl.' + System.currentTimeMillis() + '@iwb-test.example.com');
        insert u;
        return u;
    }

    @TestSetup
    static void setup() {
        Account account = new Account(Name = 'Cancel QA');
        insert account;
        insert new Opportunity(Name = 'TEST- Cancel QA', AccountId = account.Id, StageName = 'Itinerary Approved', CloseDate = Date.today(), sugati__O_Departure_Date__c = Date.today().addDays(200));
        insert new sugati__Supplier__c(Name = 'QA Cancel Supplier');
    }

    static sugati__Supplier_Booking__c line(String title, Id assignee) {
        sugati__Supplier_Booking__c line = new sugati__Supplier_Booking__c(
            RecordTypeId = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Tour').getRecordTypeId(),
            sugati__SB_Opportunity__c = [SELECT Id FROM Opportunity WHERE Name = 'TEST- Cancel QA' LIMIT 1].Id,
            sugati__SB_Supplier__c = [SELECT Id FROM sugati__Supplier__c WHERE Name = 'QA Cancel Supplier' LIMIT 1].Id,
            sugati__SB_Itinerary_Title__c = title,
            sugati__SB_From_Date__c = Date.today().addDays(150),
            Booking_Assignee__c = assignee
        );
        insert line;
        return line;
    }

    @IsTest
    static void ownerGetsARefundTaskAndBookersGetTheirs() {
        User b = booker();
        sugati__Supplier_Booking__c one = line('QA tour one', b.Id);
        sugati__Supplier_Booking__c two = line('QA tour two', UserInfo.getUserId());
        Id tripId = [SELECT Id FROM Opportunity WHERE Name = 'TEST- Cancel QA' LIMIT 1].Id;
        Test.startTest();
        update new List<sugati__Supplier_Booking__c>{
            new sugati__Supplier_Booking__c(Id = one.Id, sugati__SB_Booking_Status__c = 'Cancelled', sugati__SB_Cancellation_Amt__c = 120, Booking_Note__c = 'Cancelled: 2026-12-11 client ill'),
            new sugati__Supplier_Booking__c(Id = two.Id, sugati__SB_Booking_Status__c = 'Cancelled')
        };
        Test.stopTest();
        List<Task> refund = [SELECT Subject, Description, OwnerId FROM Task WHERE WhatId = :tripId AND Subject LIKE 'Client refund%'];
        Assert.areEqual(1, refund.size(), 'one refund Task per trip');
        Assert.isTrue(refund[0].Subject.contains('2 bookings'), refund[0].Subject);
        Assert.isTrue(refund[0].Description.contains('120.00') && refund[0].Description.contains('Cancelled: 2026-12-11 client ill'), refund[0].Description);
        List<Task> supplier = [SELECT OwnerId, Description FROM Task WHERE WhatId = :tripId AND Subject LIKE 'Supplier cancellation%'];
        Assert.areEqual(1, supplier.size(), 'only the other booker, not the person cancelling');
        Assert.areEqual(b.Id, supplier[0].OwnerId);
    }

    @IsTest
    static void onlyTheChangeToCancelled() {
        sugati__Supplier_Booking__c one = line('QA tour one', null);
        Test.startTest();
        update new sugati__Supplier_Booking__c(Id = one.Id, sugati__SB_Booking_Status__c = 'Booked');
        update new sugati__Supplier_Booking__c(Id = one.Id, sugati__SB_Booking_Status__c = 'Cancelled');
        update new sugati__Supplier_Booking__c(Id = one.Id, Booking_Note__c = 'edited after');
        Test.stopTest();
        Assert.areEqual(1, [SELECT COUNT() FROM Task WHERE Subject LIKE 'Client refund%'], 'once, on the move to Cancelled');
        Assert.areEqual('Cancelled: x', IWBBookingCancel.reason('note Cancelled: x'));
        Assert.isNull(IWBBookingCancel.reason(null));
    }
}
