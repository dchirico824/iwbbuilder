/**
 * Completion checks on Supplier Bookings that a validation rule cannot express
 * (docs/spec-tasks.md section E, Dec 11 2026).
 *
 * Tickets need every traveller's date of birth: a Rail, flight or Ferry line, or a Tour with a
 * ticket number (a ticketed tour), cannot move on from Book to Pay Deposit, Complete Payment,
 * Confirm or Final Details while any traveller on the trip has no date of birth, or the trip has
 * no travellers yet. Pauses and Booking Complete (the daily service-date sweep) are not blocked.
 *
 * The same-record checks are validation rules: Reservation_Ref_Before_Confirm and
 * Allergies_Checked_Before_Leaving_Book. The team app only shows the message.
 */
public without sharing class IWBBookingChecks {
    public static final Set<String> TICKETED_TYPES = new Set<String>{ 'Rail', 'Int_Flight', 'Dom_Flights', 'Ferry' };
    public static final Set<String> FORWARD_FROM_BOOK = new Set<String>{ 'Pay Deposit', 'Complete Payment', 'Confirm', 'Final Details' };
    public static final String DOB_MESSAGE =
        'Every traveller needs a date of birth before this ticket can move on from Book. / ' +
        'Tutti i viaggiatori devono avere la data di nascita prima che questo biglietto vada oltre Prenota.';

    /** Supplier Booking before update. */
    public static void requireTravellerDobs(List<sugati__Supplier_Booking__c> newList, Map<Id, sugati__Supplier_Booking__c> oldMap) {
        Map<Id, Schema.RecordTypeInfo> types = Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosById();
        List<sugati__Supplier_Booking__c> checked = new List<sugati__Supplier_Booking__c>();
        Set<Id> tripIds = new Set<Id>();
        for (sugati__Supplier_Booking__c line : newList) {
            sugati__Supplier_Booking__c before = oldMap.get(line.Id);
            if (before == null || before.Booking_Stage__c != 'Book' || !FORWARD_FROM_BOOK.contains(line.Booking_Stage__c)) continue;
            if (line.sugati__SB_Opportunity__c == null || line.RecordTypeId == null) continue;
            String type = types.get(line.RecordTypeId)?.getDeveloperName();
            Boolean ticketedTour = type == 'Tour' && String.isNotBlank(line.sugati__SB_Ticket_No__c);
            if (!TICKETED_TYPES.contains(type) && !ticketedTour) continue;
            checked.add(line);
            tripIds.add(line.sugati__SB_Opportunity__c);
        }
        if (checked.isEmpty()) return;

        Set<Id> withTravellers = new Set<Id>();
        Set<Id> missingDob = new Set<Id>();
        for (sugati__Group_Member__c member : [
            SELECT sugati__GM_Opportunity__c, sugati__GM_DOB__c FROM sugati__Group_Member__c WHERE sugati__GM_Opportunity__c IN :tripIds
        ]) {
            withTravellers.add(member.sugati__GM_Opportunity__c);
            if (member.sugati__GM_DOB__c == null) missingDob.add(member.sugati__GM_Opportunity__c);
        }
        for (sugati__Supplier_Booking__c line : checked) {
            Id tripId = line.sugati__SB_Opportunity__c;
            if (!withTravellers.contains(tripId) || missingDob.contains(tripId)) line.addError(DOB_MESSAGE);
        }
    }
}
