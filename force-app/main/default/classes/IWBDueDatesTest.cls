@IsTest
private class IWBDueDatesTest {
    @TestSetup
    static void setup() {
        Account account = new Account(Name = 'Due dates QA');
        insert account;
        insert new Opportunity(Name = 'TEST- Due dates QA', AccountId = account.Id, StageName = 'Itinerary Approved', CloseDate = Date.today(), sugati__O_Departure_Date__c = Date.today().addDays(120));
        insert new sugati__Supplier__c(Name = 'QA Due Supplier');
    }

    static sugati__Supplier_Booking__c line(String stage) {
        sugati__Supplier_Booking__c l = new sugati__Supplier_Booking__c(
            RecordTypeId = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Accommodation').getRecordTypeId(),
            sugati__SB_Opportunity__c = [SELECT Id FROM Opportunity WHERE Name = 'TEST- Due dates QA' LIMIT 1].Id,
            sugati__SB_Supplier__c = [SELECT Id FROM sugati__Supplier__c WHERE Name = 'QA Due Supplier' LIMIT 1].Id,
            sugati__SB_Itinerary_Title__c = 'QA hotel',
            sugati__SB_From_Date__c = Date.today().addDays(120),
            sugati__SB_To_Date__c = Date.today().addDays(123)
        );
        insert l;
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Stage__c = stage);
        return l;
    }

    @IsTest
    static void datesForEachStepWithoutSavingAnything() {
        sugati__Supplier_Booking__c l = line('Book');
        sugati__Supplier_Booking__c before = [SELECT Booking_Stage__c, Booking_Action_By__c, sugati__SB_Reservation_Ref__c FROM sugati__Supplier_Booking__c WHERE Id = :l.Id];
        Test.startTest();
        IWBDueDates.Request request = new IWBDueDates.Request();
        request.bookingId = l.Id;
        IWBDueDates.Dates dates = (IWBDueDates.Dates) JSON.deserialize(IWBDueDates.forBookings(new List<IWBDueDates.Request>{ request })[0].json, IWBDueDates.Dates.class);
        Test.stopTest();
        Assert.areEqual('Book', dates.stage);
        Map<String, IWBDueDates.StepDate> byStage = new Map<String, IWBDueDates.StepDate>();
        for (IWBDueDates.StepDate s : dates.steps) byStage.put(s.stage, s);
        Assert.areEqual('due', byStage.get('Book').kind);
        Assert.areEqual(before.Booking_Action_By__c, byStage.get('Book').dateValue);
        Assert.areEqual('expected', byStage.get('Confirm').kind);
        Assert.isNotNull(byStage.get('Confirm').dateValue, 'Confirm has an expected date: ' + IWBDueDates.lastError);
        sugati__Supplier_Booking__c after = [SELECT Booking_Stage__c, Booking_Action_By__c, sugati__SB_Reservation_Ref__c FROM sugati__Supplier_Booking__c WHERE Id = :l.Id];
        Assert.areEqual(before.Booking_Stage__c, after.Booking_Stage__c, 'nothing saved');
        Assert.areEqual(before.Booking_Action_By__c, after.Booking_Action_By__c, 'nothing saved');
        Assert.isNull(after.sugati__SB_Reservation_Ref__c, 'the placeholder ref was rolled back');
    }

    @IsTest
    static void aTrainWithMissingBirthDatesStillGetsItsDates() {
        sugati__Supplier_Booking__c l = new sugati__Supplier_Booking__c(
            RecordTypeId = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Rail').getRecordTypeId(),
            sugati__SB_Opportunity__c = [SELECT Id FROM Opportunity WHERE Name = 'TEST- Due dates QA' LIMIT 1].Id,
            sugati__SB_Supplier__c = [SELECT Id FROM sugati__Supplier__c WHERE Name = 'QA Due Supplier' LIMIT 1].Id,
            sugati__SB_From_Date__c = Date.today().addDays(120)
        );
        insert l;
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Stage__c = 'Book');
        insert new sugati__Group_Member__c(sugati__GM_Opportunity__c = l.sugati__SB_Opportunity__c, sugati__GM_First_Name__c = 'No', sugati__GM_Last_Name__c = 'Dob');
        Test.startTest();
        IWBDueDates.Dates dates = IWBDueDates.compute(l.Id);
        Test.stopTest();
        Date confirm;
        for (IWBDueDates.StepDate s : dates.steps) if (s.stage == 'Confirm') confirm = s.dateValue;
        Assert.isNotNull(confirm, 'the DOB check does not stop the preview: ' + IWBDueDates.lastError);
        Assert.isNotNull(dates.ruleDue, 'and the current rule date is known');
    }

    @IsTest
    static void ruleDueDiffersWhenChangedByHand() {
        sugati__Supplier_Booking__c l = line('Book');
        Date rule = [SELECT Booking_Action_By__c FROM sugati__Supplier_Booking__c WHERE Id = :l.Id].Booking_Action_By__c;
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Action_By__c = Date.today().addDays(3));
        Test.startTest();
        IWBDueDates.Dates dates = IWBDueDates.compute(l.Id);
        Test.stopTest();
        Assert.areEqual(Date.today().addDays(3), dates.due);
        Assert.areEqual(rule, dates.ruleDue, 'the rule date is still known');
    }

    @IsTest
    static void pausedLinesShowWhereTheyPaused() {
        sugati__Supplier_Booking__c l = line('Book');
        update new sugati__Supplier_Booking__c(Id = l.Id, Booking_Stage__c = 'Waiting on Partner');
        Test.startTest();
        IWBDueDates.Dates dates = IWBDueDates.compute(l.Id);
        Test.stopTest();
        Assert.areEqual('Waiting on Partner', dates.stage);
        Assert.isNull(dates.ruleDue);
        Assert.isFalse(dates.steps.isEmpty());
    }
}
