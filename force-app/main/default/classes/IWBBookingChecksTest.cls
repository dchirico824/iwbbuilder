@IsTest
private class IWBBookingChecksTest {
    static Id rt(String developerName) {
        return Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get(developerName).getRecordTypeId();
    }

    @TestSetup
    static void setup() {
        Account account = new Account(Name = 'Booking checks QA');
        insert account;
        insert new Opportunity(
            Name = 'TEST- Booking checks QA',
            AccountId = account.Id,
            StageName = 'Itinerary Approved',
            CloseDate = Date.today(),
            sugati__O_Departure_Date__c = Date.today().addDays(200)
        );
        insert new sugati__Supplier__c(Name = 'QA Checks Supplier');
    }

    static Id tripId() {
        return [SELECT Id FROM Opportunity WHERE Name = 'TEST- Booking checks QA' LIMIT 1].Id;
    }

    /** A line already at Book (inserted straight there: the trip is not signed, so nothing moves it). */
    static sugati__Supplier_Booking__c lineAtBook(String type, String ticketNo) {
        sugati__Supplier_Booking__c line = new sugati__Supplier_Booking__c(
            RecordTypeId = rt(type),
            sugati__SB_Opportunity__c = tripId(),
            sugati__SB_Supplier__c = [SELECT Id FROM sugati__Supplier__c WHERE Name = 'QA Checks Supplier' LIMIT 1].Id,
            sugati__SB_Itinerary_Title__c = 'QA ' + type,
            sugati__SB_From_Date__c = Date.today().addDays(150),
            sugati__SB_Ticket_No__c = ticketNo,
            Booking_Stage__c = 'Book'
        );
        insert line;
        // A flow may start new rows at Research; put it at Book for the check under test.
        if ([SELECT Booking_Stage__c FROM sugati__Supplier_Booking__c WHERE Id = :line.Id].Booking_Stage__c != 'Book') {
            update new sugati__Supplier_Booking__c(Id = line.Id, Booking_Stage__c = 'Book');
        }
        Assert.areEqual('Book', [SELECT Booking_Stage__c FROM sugati__Supplier_Booking__c WHERE Id = :line.Id].Booking_Stage__c, type + ' at Book');
        return line;
    }

    static void traveller(Date dob) {
        insert new sugati__Group_Member__c(sugati__GM_Opportunity__c = tripId(), sugati__GM_First_Name__c = 'QA', sugati__GM_Last_Name__c = 'Traveller', sugati__GM_DOB__c = dob);
    }

    static String moveTo(sugati__Supplier_Booking__c line, String stage) {
        try {
            update new sugati__Supplier_Booking__c(Id = line.Id, Booking_Stage__c = stage);
            return null;
        } catch (DmlException e) {
            return e.getMessage();
        }
    }

    @IsTest
    static void railNeedsTravellers() {
        sugati__Supplier_Booking__c rail = lineAtBook('Rail', null);
        Test.startTest();
        String error = moveTo(rail, 'Confirm');
        Test.stopTest();
        Assert.isTrue(error != null && error.contains('date of birth'), 'no travellers yet: blocked, got ' + error);
    }

    @IsTest
    static void railNeedsEveryDob() {
        traveller(Date.newInstance(1980, 5, 1));
        traveller(null);
        sugati__Supplier_Booking__c rail = lineAtBook('Rail', null);
        Test.startTest();
        String error = moveTo(rail, 'Pay Deposit');
        Test.stopTest();
        Assert.isTrue(error != null && error.contains('date of birth'), 'one DOB missing: blocked, got ' + error);
    }

    @IsTest
    static void railMovesWithAllDobs() {
        traveller(Date.newInstance(1980, 5, 1));
        sugati__Supplier_Booking__c rail = lineAtBook('Rail', null);
        Test.startTest();
        String error = moveTo(rail, 'Confirm');
        Test.stopTest();
        Assert.isNull(error, 'all DOBs present: allowed');
    }

    @IsTest
    static void pausesAreNotBlocked() {
        sugati__Supplier_Booking__c ferry = lineAtBook('Ferry', null);
        Test.startTest();
        String error = moveTo(ferry, 'Waiting on Partner');
        Test.stopTest();
        Assert.isNull(error, 'a pause is not a move forward');
    }

    @IsTest
    static void toursAreNeverBlocked() {
        traveller(null);
        sugati__Supplier_Booking__c walk = lineAtBook('Tour', null);
        sugati__Supplier_Booking__c museum = lineAtBook('Tour', 'TKT-123');
        sugati__Supplier_Booking__c excursion = lineAtBook('Excursion', 'TKT-456');
        Test.startTest();
        String walkError = moveTo(walk, 'Confirm');
        String museumError = moveTo(museum, 'Confirm');
        String excursionError = moveTo(excursion, 'Confirm');
        Test.stopTest();
        Assert.isNull(walkError, 'a tour is not checked');
        Assert.isNull(museumError, 'a tour with a ticket number is not checked either');
        Assert.isNull(excursionError, 'an excursion is not checked');
    }

    // The two validation rules, so a change to either shows up here too.

    @IsTest
    static void hotelNeedsReservationRefToConfirm() {
        sugati__Supplier_Booking__c hotel = lineAtBook('Accommodation', null);
        String blocked = moveTo(hotel, 'Confirm');
        update new sugati__Supplier_Booking__c(Id = hotel.Id, sugati__SB_Reservation_Ref__c = 'ABC123');
        String allowed = moveTo(hotel, 'Confirm');
        Assert.isTrue(blocked != null && blocked.contains('reservation reference'), 'no ref: blocked, got ' + blocked);
        Assert.isNull(allowed, 'with a ref: allowed');
    }

    @IsTest
    static void restaurantNeedsAllergiesChecked() {
        sugati__Supplier_Booking__c dinner = lineAtBook('Dinner_Reservation', null);
        String blocked = moveTo(dinner, 'Confirm');
        update new sugati__Supplier_Booking__c(Id = dinner.Id, Booking_Note__c = 'Window table\nAllergies checked: 2026-12-11 QA');
        String allowed = moveTo(dinner, 'Confirm');
        Assert.isTrue(blocked != null && blocked.contains('allergies'), 'not checked: blocked, got ' + blocked);
        Assert.isNull(allowed, 'checked: allowed');
    }
}
