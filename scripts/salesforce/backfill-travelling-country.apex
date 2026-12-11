// One-off backfill for IWBTravellingCountry (PR 50). NOT run yet: needs Peter's OK, after the deploy.
// Open trips only (IsClosed = false), never templates, never a trip that already has a row.
// Dec 11 2026 count: 174 trips. Contract Signed and Booked trips are IsClosed = true in this org, so
// they are left out; set INCLUDE_WON = true to add them (563 more) if Peter wants live trips covered.
//   sf apex run -o iwb -f scripts/salesforce/backfill-travelling-country.apex
Boolean DRY_RUN = true;
Boolean INCLUDE_WON = false;
Set<Id> ids = new Set<Id>();
for (Opportunity trip : [
    SELECT Id, StageName, IsClosed FROM Opportunity
    WHERE sugati__O_Is_Template__c = false AND sugati__O_FIT_Template__c = false
      AND Id NOT IN (SELECT sugati__TC_Opportunity__c FROM sugati__Travelling_Country__c)
]) {
    if (!trip.IsClosed || (INCLUDE_WON && (trip.StageName == 'Contract Signed' || trip.StageName == 'Booked'))) ids.add(trip.Id);
}
System.debug('Trips to backfill: ' + ids.size());
if (!DRY_RUN) System.debug('Rows added: ' + IWBTravellingCountry.ensure(ids));
