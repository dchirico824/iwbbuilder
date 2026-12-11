/**
 * Add a city's recommendation bundle to a trip in one step (Derek, Dec 10 2026).
 *
 * The bundle is IWB_City_Bundle_Item__mdt, the curated list the "IWB Add City Recommendations"
 * pilot screen flow uses. This creates the same Recommendation lines that flow does (same
 * fields, bundle order: Lunch, Dinner, Walk-in Dinner, Aperitivo, Gelato, Shopping, Attraction),
 * and skips any place already on the trip, so pressing it twice adds nothing.
 *
 * Invocable so the Team App calls it (/actions/custom/apex/IWBCityRecommendations) and the
 * rule stays in Salesforce (decision #4). The pilot flow is untouched.
 */
public with sharing class IWBCityRecommendations {
    @TestVisible static List<IWB_City_Bundle_Item__mdt> testItems;

    public class Request {
        @InvocableVariable(required=true label='Trip Id') public Id tripId;
        @InvocableVariable(required=true label='Where to go (city) Id') public Id cityId;
        @InvocableVariable(label='Trip day (default 1)') public Integer day;
    }

    public class Result {
        @InvocableVariable(label='Lines added') public Integer added;
        @InvocableVariable(label='Already on the trip') public Integer skipped;
        @InvocableVariable(label='Places in the bundle') public Integer bundleSize;
    }

    @InvocableMethod(label='IWB Add City Recommendations' description='Adds a city recommendation bundle to a trip, skipping places already on it.')
    public static List<Result> add(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request request : requests) results.add(addOne(request));
        return results;
    }

    static List<IWB_City_Bundle_Item__mdt> bundle(Id cityId) {
        if (testItems != null) return testItems;
        String city = String.valueOf(cityId);
        // City_Id__c is stored as text; match the 15- or 18-character form.
        return [
            SELECT DeveloperName, Activity_Id__c, Category__c, Item_Name__c, City_Id__c
            FROM IWB_City_Bundle_Item__mdt
            WHERE City_Id__c = :city OR City_Id__c = :city.left(15)
            ORDER BY DeveloperName
        ];
    }

    static Result addOne(Request request) {
        Result result = new Result();
        result.added = 0;
        result.skipped = 0;
        List<IWB_City_Bundle_Item__mdt> items = bundle(request.cityId);
        result.bundleSize = items.size();
        if (items.isEmpty()) return result;

        Opportunity trip = [SELECT Id, sugati__O_Departure_Date__c FROM Opportunity WHERE Id = :request.tripId];
        Integer day = request.day == null || request.day < 1 ? 1 : request.day;
        Date serviceDate = trip.sugati__O_Departure_Date__c == null ? null : trip.sugati__O_Departure_Date__c.addDays(day - 1);

        Set<Id> onTrip = new Set<Id>();
        Decimal lastOrder = 0;
        for (sugati__Supplier_Booking__c line : [
            SELECT sugati__SB_What_to_do__c, sugati__SB_Order__c
            FROM sugati__Supplier_Booking__c
            WHERE sugati__SB_Opportunity__c = :trip.Id
        ]) {
            if (line.sugati__SB_What_to_do__c != null) onTrip.add(line.sugati__SB_What_to_do__c);
            if (line.sugati__SB_Order__c != null && line.sugati__SB_Order__c > lastOrder) lastOrder = line.sugati__SB_Order__c;
        }

        // Two record types are called Recommendation; Sugati Journey's active one is the real one.
        Id recommendation = [
            SELECT Id FROM RecordType
            WHERE SobjectType = 'sugati__Supplier_Booking__c' AND DeveloperName = 'Recommendation' AND IsActive = true
            ORDER BY NamespacePrefix NULLS LAST LIMIT 1
        ].Id;
        List<sugati__Supplier_Booking__c> rows = new List<sugati__Supplier_Booking__c>();
        for (IWB_City_Bundle_Item__mdt item : items) {
            Id activityId;
            try {
                activityId = Id.valueOf(item.Activity_Id__c);
            } catch (Exception badId) {
                continue;
            }
            if (onTrip.contains(activityId)) {
                result.skipped++;
                continue;
            }
            onTrip.add(activityId);
            lastOrder++;
            rows.add(new sugati__Supplier_Booking__c(
                RecordTypeId = recommendation,
                sugati__SB_Opportunity__c = trip.Id,
                sugati__SB_What_to_do__c = activityId,
                sugati__SB_Where_to_go__c = request.cityId,
                sugati__S_SB_Excursion_Categories__c = item.Category__c,
                sugati__SB_Day__c = day,
                sugati__SB_From_Date__c = serviceDate,
                sugati__SB_To_Date__c = serviceDate,
                sugati__SB_Duration__c = 0,
                sugati__SB_Order__c = lastOrder,
                sugati__SB_Show_in_Itinerary__c = true,
                sugati__SB_Hide_In_Itinerary_Day_By_Day__c = true,
                sugati__SB_Hide_In_Itinerary_At_A_Glance__c = true,
                sugati__SB_Exclude_From_RSP__c = true
            ));
        }
        if (!rows.isEmpty()) insert rows;
        result.added = rows.size();
        return result;
    }
}