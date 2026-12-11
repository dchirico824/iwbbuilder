/** Lines added, or given a real supplier, after a trip is signed go straight to Book (IWBBookingWork). */
trigger IWBBookingLineTrigger on sugati__Supplier_Booking__c (after insert, after update) {
    IWBBookingWork.handleLines(Trigger.new, Trigger.oldMap);
}
