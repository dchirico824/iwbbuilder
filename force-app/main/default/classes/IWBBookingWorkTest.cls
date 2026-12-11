@IsTest
private class IWBBookingWorkTest {
    static Id rt(String developerName) {
        return Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get(developerName).getRecordTypeId();
    }

    static User makeUser(String alias) {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'System Administrator' LIMIT 1];
        User u = new User(
            Alias = alias,
            Email = alias + '@example.com',
            EmailEncodingKey = 'UTF-8',
            LastName = 'Booker ' + alias,
            LanguageLocaleKey = 'en_US',
            LocaleSidKey = 'en_US',
            ProfileId = p.Id,
            TimeZoneSidKey = 'Europe/Rome',
            Username = alias + '.' + System.currentTimeMillis() + '@iwb-test.example.com'
        );
        insert u;
        return u;
    }

    static void pool(List<User> bookers, Integer capacity) {
        List<IWB_Booker__mdt> rows = new List<IWB_Booker__mdt>();
        for (User u : bookers) rows.add(new IWB_Booker__mdt(Username__c = u.Username, Active__c = true, Capacity__c = capacity));
        IWBBookingWork.testBookers = rows;
    }

    @TestSetup
    static void setup() {
        Account account = new Account(Name = 'Booking work QA');
        insert account;
        insert new Opportunity(
            Name = 'TEST- Booking work QA',
            AccountId = account.Id,
            StageName = 'Itinerary Approved',
            CloseDate = Date.today(),
            sugati__O_Departure_Date__c = Date.today().addDays(200)
        );
        insert new List<sugati__Supplier__c>{
            new sugati__Supplier__c(Name = 'QA Hotel'),
            new sugati__Supplier__c(Name = 'QA Activity – TBD'),
            new sugati__Supplier__c(Name = 'QA Guide')
        };
    }

    static Opportunity trip() {
        return [SELECT Id FROM Opportunity WHERE Name = 'TEST- Booking work QA' LIMIT 1];
    }

    static Id supplier(String name) {
        return [SELECT Id FROM sugati__Supplier__c WHERE Name = :name LIMIT 1].Id;
    }

    static sugati__Supplier_Booking__c line(Id tripId, String type, Id supplierId, String title) {
        return new sugati__Supplier_Booking__c(
            RecordTypeId = rt(type),
            sugati__SB_Opportunity__c = tripId,
            sugati__SB_Supplier__c = supplierId,
            sugati__SB_Itinerary_Title__c = title,
            Booking_Note__c = title, // the test's handle (a flow rewrites titles)
            sugati__SB_From_Date__c = Date.today().addDays(150)
        );
    }

    static Map<String, sugati__Supplier_Booking__c> lines(Id tripId) {
        Map<String, sugati__Supplier_Booking__c> byTitle = new Map<String, sugati__Supplier_Booking__c>();
        for (sugati__Supplier_Booking__c l : [
            SELECT Booking_Note__c, Booking_Stage__c, Booking_Assignee__c FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = :tripId
        ]) {
            byTitle.put(l.Booking_Note__c, l);
        }
        return byTitle;
    }

    @IsTest
    static void signingMovesBookableLinesToBookUnderOneBooker() {
        User a = makeUser('bka');
        User b = makeUser('bkb');
        pool(new List<User>{ a, b }, 40);
        Opportunity t = trip();
        insert new List<sugati__Supplier_Booking__c>{
            line(t.Id, 'Accommodation', supplier('QA Hotel'), 'Hotel'),
            line(t.Id, 'Excursion', supplier('QA Guide'), 'Tour'),
            line(t.Id, 'Excursion', supplier('QA Activity – TBD'), 'TBD tour'),
            line(t.Id, 'Excursion', null, 'No supplier'),
            line(t.Id, 'Own_arrangement', null, 'Own flights'),
            line(t.Id, 'City_Info', null, 'City guide')
        };
        sugati__Supplier_Booking__c confirmed = line(t.Id, 'Rail', supplier('QA Guide'), 'Train already confirming');
        insert confirmed;
        update new sugati__Supplier_Booking__c(Id = confirmed.Id, Booking_Stage__c = 'Confirm');

        Test.startTest();
        update new Opportunity(Id = t.Id, StageName = 'Contract Signed');
        Test.stopTest();

        Map<String, sugati__Supplier_Booking__c> after = lines(t.Id);
        Id booker = after.get('Hotel').Booking_Assignee__c;
        System.assert(booker == a.Id || booker == b.Id, 'Assigned from the pool');
        System.assertEquals('Book', after.get('Hotel').Booking_Stage__c);
        System.assertEquals('Book', after.get('Tour').Booking_Stage__c);
        System.assertEquals(booker, after.get('Tour').Booking_Assignee__c, 'One booker for the whole trip');
        System.assertEquals('Research', after.get('TBD tour').Booking_Stage__c, 'TBD placeholder stays in Research');
        System.assertEquals('Research', after.get('No supplier').Booking_Stage__c);
        System.assertEquals(null, after.get('TBD tour').Booking_Assignee__c);
        System.assertEquals('Final Details', after.get('Own flights').Booking_Stage__c);
        System.assertEquals(null, after.get('Own flights').Booking_Assignee__c);
        System.assertEquals(null, after.get('City guide').Booking_Stage__c, 'Not bookable: untouched');
        System.assertEquals('Confirm', after.get('Train already confirming').Booking_Stage__c, 'Past Research: untouched');
        System.assertEquals('Contract Signed', [SELECT StageName FROM Opportunity WHERE Id = :t.Id].StageName, 'The trip save succeeded');
    }

    @IsTest
    static void linesAddedAfterSigningGoToTheTripsBooker() {
        User a = makeUser('bkc');
        pool(new List<User>{ a }, 40);
        Opportunity t = trip();
        insert line(t.Id, 'Accommodation', supplier('QA Hotel'), 'Hotel');
        update new Opportunity(Id = t.Id, StageName = 'Contract Signed');

        Test.startTest();
        sugati__Supplier_Booking__c later = line(t.Id, 'Excursion', supplier('QA Guide'), 'Added later');
        sugati__Supplier_Booking__c research = line(t.Id, 'Excursion', supplier('QA Guide'), 'Needs research');
        research.Needs_Research__c = true;
        sugati__Supplier_Booking__c tbd = line(t.Id, 'Excursion', supplier('QA Activity – TBD'), 'TBD later');
        insert new List<sugati__Supplier_Booking__c>{ later, research, tbd };
        // Given a real supplier later: goes to Book too.
        update new sugati__Supplier_Booking__c(Id = tbd.Id, sugati__SB_Supplier__c = supplier('QA Guide'));
        Test.stopTest();

        Map<String, sugati__Supplier_Booking__c> after = lines(t.Id);
        System.assertEquals('Book', after.get('Added later').Booking_Stage__c);
        System.assertEquals(after.get('Hotel').Booking_Assignee__c, after.get('Added later').Booking_Assignee__c, 'Same booker as the trip');
        System.assertEquals('Research', after.get('Needs research').Booking_Stage__c, 'Flagged by the builder: stays in Research');
        System.assertEquals('Book', after.get('TBD later').Booking_Stage__c, 'Real supplier set: goes to Book');
    }

    @IsTest
    static void roundRobinPicksMostRoomThenFewerBookings() {
        IWBBookingWork.testBookers = new List<IWB_Booker__mdt>();
        IWBBookingWork.Pool p = new IWBBookingWork.Pool();
        IWBBookingWork.Member busy = new IWBBookingWork.Member(UserInfo.getUserId(), 'Busy', 40);
        busy.open = 30;
        IWBBookingWork.Member free = new IWBBookingWork.Member(trip().Id, 'Free', 40); // any Id works for the choice
        free.open = 5;
        p.members = new List<IWBBookingWork.Member>{ busy, free };
        System.assertEquals(free.userId, p.take(10), 'Most room left');
        System.assertEquals(15, free.open, 'The trip counts against them');
        free.open = 30;
        free.total = 100;
        busy.total = 50;
        System.assertEquals(busy.userId, p.take(1), 'Tie: fewer bookings overall');
        p.members = new List<IWBBookingWork.Member>();
        p.fallback = UserInfo.getUserId();
        System.assertEquals(UserInfo.getUserId(), p.take(3), 'Nobody active: the fallback');
    }

    @IsTest
    static void tbdAndStageRules() {
        sugati__Supplier_Booking__c l = new sugati__Supplier_Booking__c();
        System.assert(IWBBookingWork.isTbd(l), 'No supplier is TBD');
        sugati__Supplier_Booking__c cancelled = (sugati__Supplier_Booking__c) JSON.deserialize(
            '{"attributes":{"type":"sugati__Supplier_Booking__c"},"RecordType":{"Name":"Excursion"},"sugati__SB_Booking_Status__c":"Cancelled"}',
            sugati__Supplier_Booking__c.class
        );
        System.assertEquals(null, IWBBookingWork.nextStage(cancelled, false), 'Cancelled: untouched');
    }
}
