@IsTest
private class IWBCityRecommendationsTest {
    @TestSetup
    static void setup() {
        Account account = new Account(Name = 'City recs QA');
        insert account;
        insert new Opportunity(
            Name = 'TEST- City recs QA',
            AccountId = account.Id,
            StageName = 'Enquiry',
            CloseDate = Date.today(),
            sugati__O_Departure_Date__c = Date.today().addDays(100)
        );
        insert new sugati__Where_to_go__c(Name = 'QA City');
        insert new List<sugati__Activity__c>{
            new sugati__Activity__c(Name = 'QA Lunch spot'),
            new sugati__Activity__c(Name = 'QA Gelato'),
            new sugati__Activity__c(Name = 'QA Museum')
        };
    }

    static IWBCityRecommendations.Request request(Integer day) {
        IWBCityRecommendations.Request r = new IWBCityRecommendations.Request();
        r.tripId = [SELECT Id FROM Opportunity WHERE Name = 'TEST- City recs QA' LIMIT 1].Id;
        r.cityId = [SELECT Id FROM sugati__Where_to_go__c WHERE Name = 'QA City' LIMIT 1].Id;
        r.day = day;
        return r;
    }

    static void bundle() {
        List<IWB_City_Bundle_Item__mdt> items = new List<IWB_City_Bundle_Item__mdt>();
        Integer i = 0;
        for (sugati__Activity__c a : [SELECT Id, Name FROM sugati__Activity__c WHERE Name LIKE 'QA %' ORDER BY Name]) {
            items.add(new IWB_City_Bundle_Item__mdt(DeveloperName = 'QA_' + i++, Activity_Id__c = a.Id, Category__c = 'Lunch', Item_Name__c = a.Name));
        }
        items.add(new IWB_City_Bundle_Item__mdt(DeveloperName = 'QA_bad', Activity_Id__c = 'not-an-id', Category__c = 'Lunch', Item_Name__c = 'Bad'));
        IWBCityRecommendations.testItems = items;
    }

    @IsTest
    static void addsTheBundleOnceAndSkipsPlacesAlreadyOnTheTrip() {
        bundle();
        Test.startTest();
        IWBCityRecommendations.Result first = IWBCityRecommendations.add(new List<IWBCityRecommendations.Request>{ request(2) })[0];
        IWBCityRecommendations.Result second = IWBCityRecommendations.add(new List<IWBCityRecommendations.Request>{ request(2) })[0];
        Test.stopTest();

        System.assertEquals(3, first.added);
        System.assertEquals(0, first.skipped);
        System.assertEquals(0, second.added, 'Pressing it twice adds nothing');
        System.assertEquals(3, second.skipped);
        List<sugati__Supplier_Booking__c> rows = [
            SELECT RecordType.DeveloperName, sugati__S_SB_Excursion_Categories__c, sugati__SB_Show_in_Itinerary__c,
                   sugati__SB_Hide_In_Itinerary_Day_By_Day__c, sugati__SB_Exclude_From_RSP__c, sugati__SB_From_Date__c
            FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = :request(2).tripId
        ];
        System.assertEquals(3, rows.size());
        for (sugati__Supplier_Booking__c row : rows) {
            System.assertEquals('Recommendation', row.RecordType.DeveloperName);
            System.assertEquals('Lunch', row.sugati__S_SB_Excursion_Categories__c);
            System.assert(row.sugati__SB_Show_in_Itinerary__c && row.sugati__SB_Hide_In_Itinerary_Day_By_Day__c && row.sugati__SB_Exclude_From_RSP__c);
            // IWB_Recommendation_Rows_Park_On_Day_1 parks recommendation rows on day 1.
            System.assertNotEquals(null, row.sugati__SB_From_Date__c);
        }
    }

    @IsTest
    static void emptyBundleAddsNothing() {
        IWBCityRecommendations.testItems = new List<IWB_City_Bundle_Item__mdt>();
        IWBCityRecommendations.Result r = IWBCityRecommendations.add(new List<IWBCityRecommendations.Request>{ request(null) })[0];
        System.assertEquals(0, r.added);
        System.assertEquals(0, r.bundleSize);
    }

    @IsTest
    static void readsTheRealBundleWhenNotInjected() {
        // No rows for a test city: exercises the metadata query.
        IWBCityRecommendations.Result r = IWBCityRecommendations.add(new List<IWBCityRecommendations.Request>{ request(1) })[0];
        System.assertEquals(0, r.added);
    }
}