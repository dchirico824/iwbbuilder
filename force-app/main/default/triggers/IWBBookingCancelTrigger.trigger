/** Supplier Bookings cancelled: Tasks for the trip owner and bookers (IWBBookingCancel). */
trigger IWBBookingCancelTrigger on sugati__Supplier_Booking__c (after update) {
    IWBBookingCancel.notify(Trigger.new, Trigger.oldMap);
}
