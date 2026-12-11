@IsTest private class IWBTravellingCountryTest {
    @TestSetup static void setup() {
        sugati__Continent__c europe = new sugati__Continent__c(Name = 'Europe');
        insert europe;
        insert new sugati__Country__c(Name = 'Italy', sugati__C_Continent__c = europe.Id);
        insert new Account(Name = 'IWB travelling country QA');
    }
    static Opportunity trip(String name, Boolean template) {
        return new Opportunity(Name = name, AccountId = [SELECT Id FROM Account LIMIT 1].Id, StageName = 'Enquiry',
            CloseDate = Date.today().addDays(30), sugati__O_Is_Template__c = template);
    }
    static Integer rowsFor(Id tripId) {
        return [SELECT COUNT() FROM sugati__Travelling_Country__c WHERE sugati__TC_Opportunity__c = :tripId];
    }

    @IsTest static void newTripsGetItalyOnceInBulk() {
        List<Opportunity> trips = new List<Opportunity>();
        for (Integer i = 0; i < 40; i++) trips.add(trip('QA trip ' + i, false));
        Test.startTest();
        insert trips;
        Test.stopTest();
        Id italy = [SELECT Id FROM sugati__Country__c WHERE Name = 'Italy'].Id;
        System.assertEquals(40, [SELECT COUNT() FROM sugati__Travelling_Country__c WHERE sugati__TC_Opportunity__c IN :trips AND sugati__TC_Country__c = :italy]);
        // (40, not 200: the other Opportunity automation in the org runs out of queries on big test inserts.)
        // Running it again adds nothing: a trip with a row is left alone.
        System.assertEquals(0, IWBTravellingCountry.ensure(new Map<Id, Opportunity>(trips).keySet()));
        System.assertEquals(1, rowsFor(trips[0].Id));
    }

    @IsTest static void templatesAreSkipped() {
        Opportunity template = trip('QA template', true);
        insert template;
        System.assertEquals(0, rowsFor(template.Id));
    }

    @IsTest static void backfillAddsOnlyWhereMissing() {
        Opportunity a = trip('QA a', true), b = trip('QA b', true);
        insert new List<Opportunity>{ a, b };
        insert new sugati__Travelling_Country__c(sugati__TC_Opportunity__c = a.Id, sugati__TC_Country__c = [SELECT Id FROM sugati__Country__c LIMIT 1].Id, sugati__TC_Cover_Image__c = false);
        System.assertEquals(1, IWBTravellingCountry.ensure(new Set<Id>{ a.Id, b.Id }));
        System.assertEquals(1, rowsFor(a.Id));
        System.assertEquals(1, rowsFor(b.Id));
    }

    @IsTest static void noItalyNoRows() {
        delete [SELECT Id FROM sugati__Country__c];
        Opportunity t = trip('QA no country', false);
        insert t;
        System.assertEquals(0, rowsFor(t.Id));
    }
}
