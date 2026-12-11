/** Booking work when a trip reaches Contract Signed (IWBBookingWork). */
trigger IWBBookingWorkTrigger on Opportunity (after update) {
    IWBBookingWork.handleTrips(Trigger.new, Trigger.oldMap);
}
