/** Checklist items when a trip reaches Contract Signed or Itinerary Approved (IWBChecklistGenerator). */
trigger IWBChecklistTrigger on Opportunity (after update) {
    IWBChecklistGenerator.handleAfterUpdate(Trigger.new, Trigger.oldMap);
}
