/**
 * Maintains the unmanaged Client Payment schedule for Italy With Bella (after update), and gives
 * each new trip its Travelling Country row (after insert, IWBTravellingCountry).
 */
trigger IWBOpportunityTrigger on Opportunity (after insert, after update) {
    if (Trigger.isInsert) IWBTravellingCountry.afterInsert(Trigger.new);
    else IWBOpportunityTriggerHandler.handleAfterUpdate(Trigger.new, Trigger.oldMap);
}
