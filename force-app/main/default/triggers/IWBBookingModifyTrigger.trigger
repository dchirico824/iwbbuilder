/** A booking moved to Modify: Task for the trip owner (IWBBookingModify). */
trigger IWBBookingModifyTrigger on sugati__Supplier_Booking__c (after update) {
    IWBBookingModify.notifyOwners(Trigger.new, Trigger.oldMap);
}
