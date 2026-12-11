/** Completion checks on Supplier Bookings that need other records (IWBBookingChecks). */
trigger IWBBookingChecksTrigger on sugati__Supplier_Booking__c (before update) {
    IWBBookingChecks.requireTravellerDobs(Trigger.new, Trigger.oldMap);
}
