/**
 * Every trip travels to Italy: give each new non-template trip one Travelling Country row (Italy).
 *
 * The digital itinerary's "Prep & Culture Info" tab (More Details) shows the PLEASE NOTE Itinerary
 * Content tied to Country = Italy, and only on trips with a sugati__Travelling_Country__c row for
 * Italy (Dec 11 2026: Caleb Williams and Becky Test have one and show the tab; trips from the web
 * form and the Team App had none, so the tab was missing). Sugati adds the row only when a country is
 * picked in its planner, so it is added here for every trip, however it was created.
 *
 * Called after insert from IWBOpportunityTrigger. Bulk: two queries and one insert per batch.
 * Never touches a trip that already has a Travelling Country row, or a template.
 */
public with sharing class IWBTravellingCountry {
    public static final String COUNTRY = 'Italy';

    public static void afterInsert(List<Opportunity> trips) {
        Set<Id> ids = new Set<Id>();
        for (Opportunity trip : trips) {
            if (trip.sugati__O_Is_Template__c != true && trip.sugati__O_FIT_Template__c != true) ids.add(trip.Id);
        }
        ensure(ids);
    }

    /** Adds the Italy row to each of these trips that has no Travelling Country row. Returns how many were added. */
    public static Integer ensure(Set<Id> tripIds) {
        if (tripIds == null || tripIds.isEmpty()) return 0;
        List<sugati__Country__c> italy = [SELECT Id FROM sugati__Country__c WHERE Name = :COUNTRY ORDER BY CreatedDate LIMIT 1];
        if (italy.isEmpty()) return 0;
        Set<Id> covered = new Set<Id>();
        for (sugati__Travelling_Country__c row : [
            SELECT sugati__TC_Opportunity__c FROM sugati__Travelling_Country__c WHERE sugati__TC_Opportunity__c IN :tripIds
        ]) covered.add(row.sugati__TC_Opportunity__c);
        List<sugati__Travelling_Country__c> rows = new List<sugati__Travelling_Country__c>();
        for (Id tripId : tripIds) {
            if (covered.contains(tripId)) continue;
            rows.add(new sugati__Travelling_Country__c(
                sugati__TC_Opportunity__c = tripId,
                sugati__TC_Country__c = italy[0].Id,
                sugati__TC_Cover_Image__c = false
            ));
        }
        if (!rows.isEmpty()) insert rows;
        return rows.size();
    }
}
