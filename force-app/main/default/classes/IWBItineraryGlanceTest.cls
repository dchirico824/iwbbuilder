@IsTest private class IWBItineraryGlanceTest {
 private static Id typ(String n){return Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get(n).getRecordTypeId();}
 @TestSetup static void setup(){
  Account a=new Account(Name='IWB isolated preview QA');insert a;
  Opportunity o=new Opportunity(Name='IWB isolated preview QA',AccountId=a.Id,StageName='Enquiry',CloseDate=Date.today());insert o;
  insert new sugati__Supplier__c(Name='Preview QA Hotel',sugati__S_Type__c='Hotel',sugati__S_Description__c='<p>Full hotel character and website.</p>');
  insert new sugati__Activity__c(Name='Preview QA Experience',sugati__WH_Description__c='Full source description must remain intact.',IWB_At_A_Glance_Summary__c='Explore historic streets with a local guide.');
 }
 private static sugati__Supplier_Booking__c make(String type){
  sugati__Supplier_Booking__c r=new sugati__Supplier_Booking__c(RecordTypeId=typ(type),sugati__SB_Opportunity__c=[SELECT Id FROM Opportunity LIMIT 1].Id,sugati__SB_Itinerary_Title__c='Preview '+type,sugati__SB_Itinerary_Description__c='<p>Complete selected experience.</p>',sugati__SB_From_Date__c=Date.today().addDays(60),sugati__SB_To_Date__c=Date.today().addDays(63),sugati__SB_Duration__c=type=='Accommodation'? 3 : 0,sugati__SB_Day__c=1,sugati__SB_Order__c=1,sugati__SB_Show_in_Itinerary__c=true,Final_Details_Managed__c=true,Publish_Final_Details__c=false);
  if(type=='Accommodation'){r.sugati__SB_Supplier__c=[SELECT Id FROM sugati__Supplier__c LIMIT 1].Id;r.sugati__SB_Room_Type__c='Deluxe & Balcony';}
  else r.sugati__SB_What_to_do__c=[SELECT Id FROM sugati__Activity__c LIMIT 1].Id;
  insert r;return r;
 }
 private static sugati__Supplier_Booking__c read(Id id){return [SELECT Id,IWB_At_A_Glance_Managed__c,sugati__SB_Opportunity__c,sugati__SB_Itinerary_Description__c,sugati__SB_Itinerary_At_A_Glance__c,Publish_Final_Details__c,sugati__S_SB_Final_Message__c,Booking_Stage__c,Is_Task__c FROM sugati__Supplier_Booking__c WHERE Id=:id];}
 private static void approve(Id id){sugati__Supplier_Booking__c r=read(id);update new Opportunity(Id=r.sugati__SB_Opportunity__c,StageName='Contract Signed');update new sugati__Supplier_Booking__c(Id=id,sugati__SB_Booking_Status__c='Booked',Publish_Final_Details__c=true);}
 @IsTest static void hotelProposalRoomOnceAndFullDescriptionPreserved(){
  sugati__Supplier_Booking__c r=make('Accommodation');String view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;
  System.assert(view.contains('3 nights'));System.assertEquals(1,view.countMatches('Room type:'));System.assertEquals(1,view.countMatches('Deluxe &amp; Balcony'));System.assert(!view.contains('Confirmation:'));System.assert(read(r.Id).sugati__SB_Itinerary_Description__c.contains('Complete selected experience.'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Junior Suite');view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(view.contains('Junior Suite'));System.assert(!view.contains('Balcony'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c=null);System.assert(!read(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Room type:'));
 }
 @IsTest static void bookedHotelWaitsForReviewThenSynchronizesActualFields(){
  sugati__Supplier_Booking__c r=make('Accommodation');
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Booking_Ref__c='QA-HOTEL-1',sugati__SB_Check_In_Time__c='15:00',sugati__SB_Departure_Time__c='11:00',sugati__SB_Booking_Status__c='Booked');
  System.assert(!read(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('QA-HOTEL-1'));
  approve(r.Id);String view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(view.contains('QA-HOTEL-1'));System.assert(view.contains('3:00 PM'));System.assert(view.contains('11:00 AM'));System.assertEquals(1,view.countMatches('Room type:'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Booking_Ref__c='QA-HOTEL-2');view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(view.contains('QA-HOTEL-2'));System.assert(!view.contains('QA-HOTEL-1'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Booking_Ref__c=null,sugati__SB_Check_In_Time__c=null);view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(!view.contains('Confirmation:'));System.assert(!view.contains('Check-in from:'));
 }
 @IsTest static void excursionContactLayoutAndUnpublish(){
  sugati__Supplier_Booking__c r=make('Excursion');update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Name_Of_Driver__c='QA Guide',sugati__SB_Phone_No__c='+39 000 000000',sugati__SB_Pickup_Point__c='QA museum entrance',sugati__SB_From_Time__c='14:00',sugati__SB_To_Time__c='17:30');
  String view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(view.contains('Explore historic streets'));System.assert(view.contains('Guide name:</strong> QA Guide'),'Booker-entered guide shows before release.');System.assert(view.contains('Contact number:</strong> +39 000 000000'));System.assert(view.contains('Meeting point:</strong> QA museum entrance'));System.assert(view.contains('Proposed time:'));
  approve(r.Id);view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(view.contains('Guide name:</strong> QA Guide'));System.assert(view.contains('Contact number:</strong> +39 000 000000'));System.assert(view.contains('Meeting point:</strong> QA museum entrance'));System.assert(view.contains('2:00 PM'));System.assert(view.contains('5:30 PM'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Phone_No__c=null,sugati__SB_Name_Of_Driver__c=null);view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(!view.contains('Contact number:'));System.assert(!view.contains('Guide name:'));
  update new sugati__Supplier_Booking__c(Id=r.Id,Publish_Final_Details__c=false);view=read(r.Id).sugati__SB_Itinerary_At_A_Glance__c;System.assert(view.contains('Proposed time:'),view);System.assert(view.contains('QA museum entrance'),'Booker-entered meeting point stays before release.');
 }
 @IsTest static void templateAndOptionsNeverReleaseLogistics(){
  sugati__Supplier_Booking__c r=make('Excursion');approve(r.Id);
  update new Opportunity(Id=r.sugati__SB_Opportunity__c,sugati__O_Is_Template__c=true);
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Pickup_Point__c='Private QA point');System.assert(!read(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Private QA point'));
 }
 @IsTest static void confirmedChoiceReleasesOnlyTheReviewedBooking(){
  sugati__Supplier_Booking__c chosen=make('Accommodation'),alternative=make('Accommodation');sugati__Supplier_Booking_Choice__c groupRow=new sugati__Supplier_Booking_Choice__c();insert groupRow;
  update new List<sugati__Supplier_Booking__c>{new sugati__Supplier_Booking__c(Id=chosen.Id,sugati__S_SB_Supplier_Booking_Choice__c=groupRow.Id,sugati__SB_Booking_Ref__c='QA-CHOSEN'),new sugati__Supplier_Booking__c(Id=alternative.Id,sugati__S_SB_Supplier_Booking_Choice__c=groupRow.Id,sugati__SB_Booking_Ref__c='QA-ALTERNATIVE')};
  approve(chosen.Id);System.assert(read(chosen.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('QA-CHOSEN'));System.assert(!read(alternative.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('QA-ALTERNATIVE'));
 }
 @IsTest static void componentsBulkAndSourceState(){
  List<sugati__Supplier_Booking__c> rows=new List<sugati__Supplier_Booking__c>();Id trip=[SELECT Id FROM Opportunity LIMIT 1].Id,activity=[SELECT Id FROM sugati__Activity__c LIMIT 1].Id;
  for(String type:new List<String>{'City_Info','City_Guide','Lunch_your_choice','Dinner_your_choice','Breakfast_your_choice','Aperitivo_Time','Dinner_Reservation','Lunch_Reservation','Int_Flight','Dom_Flights','Rail','Ferry','Transfer','Private_Road_Transfer','Private_Speed_Boat_Transfer','Private_Transfer_with_Excursion','Car_Hire','Check_Out','Free_Time','Days_at_Leisure','Own_Arrangement','Tour'}){
   Map<String,Schema.RecordTypeInfo> allowed=Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName();if(!allowed.containsKey(type)||!allowed.get(type).isActive()||!allowed.get(type).isAvailable())continue;
   rows.add(new sugati__Supplier_Booking__c(RecordTypeId=typ(type),sugati__SB_Opportunity__c=trip,sugati__SB_What_to_do__c=activity,sugati__SB_From_Date__c=Date.today().addDays(80),sugati__SB_To_Date__c=Date.today().addDays(80),sugati__SB_Duration__c=0,sugati__SB_Itinerary_Title__c='QA '+type,sugati__SB_Itinerary_Description__c='Selected full copy.'));
  }
  Test.startTest();insert rows;Test.stopTest();
  for(sugati__Supplier_Booking__c r:[SELECT sugati__SB_Itinerary_At_A_Glance__c FROM sugati__Supplier_Booking__c WHERE Id IN :rows])System.assert(!String.isBlank(r.sugati__SB_Itinerary_At_A_Glance__c));
  System.assertEquals('Full source description must remain intact.',[SELECT sugati__WH_Description__c FROM sugati__Activity__c LIMIT 1].sugati__WH_Description__c);
 }
 @IsTest static void explicitCustomOutlinePreserved(){
  sugati__Supplier_Booking__c r=make('Accommodation');update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_At_A_Glance__c='<p>Specifically edited custom outline.</p>');
  System.assertEquals(false,read(r.Id).IWB_At_A_Glance_Managed__c);System.assert(read(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Specifically edited custom outline.'));
 }
 @IsTest static void existingNativeFieldsRegenerateWithoutHelperFieldAccess(){
  sugati__Supplier_Booking__c r=make('Excursion');Id activity=[SELECT Id FROM sugati__Activity__c LIMIT 1].Id;
  update new sugati__Activity__c(Id=activity,IWB_At_A_Glance_Summary__c=null);
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_At_A_Glance__c='<p>Custom outline.</p>');
  System.assertEquals(false,read(r.Id).IWB_At_A_Glance_Managed__c);
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_At_A_Glance__c=null);
  System.assertEquals(true,read(r.Id).IWB_At_A_Glance_Managed__c);System.assert(read(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Complete selected experience.'));
  System.assertEquals('',IWBItineraryGlance.excerpt('Phone: +39 123456789.'));
  System.assert(read(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Preview Excursion'));
  System.assert(!IWBItineraryGlance.excerpt('Visit the city. Meeting point: Private address.').contains('Private address'));
 }
 @IsTest static void regenerateHotelKeepsFullProfileAndLinkSeparate(){
  sugati__Supplier_Booking__c r=make('Accommodation');
  String profile='<p>A characterful central stay with a peaceful garden.</p><p><strong>Why consider this stay</strong><br/>A local base between planned visits.</p><p><strong>Highlights</strong></p><ul><li>Garden</li><li>Central setting</li></ul><p><a href="https://example.com/property">Explore the property</a></p>';
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_Description__c=profile,sugati__SB_Itinerary_At_A_Glance__c='<p>Old bespoke hotel outline.</p>');
  System.assertEquals(false,read(r.Id).IWB_At_A_Glance_Managed__c);
  String savedFull=read(r.Id).sugati__SB_Itinerary_Description__c;
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_At_A_Glance__c=null);
  sugati__Supplier_Booking__c current=read(r.Id);String view=current.sugati__SB_Itinerary_At_A_Glance__c;
  System.assertEquals(true,current.IWB_At_A_Glance_Managed__c,'Clear/save must enroll a hotel even with an existing room and full description.');
  System.assert(view.contains('Stay:</strong>'));System.assertEquals(1,view.countMatches('Room type:'));
  System.assert(!view.contains('Why consider'));System.assert(!view.contains('Explore the property'),'The full profile belongs in Description.');
  System.assertEquals(savedFull,current.sugati__SB_Itinerary_Description__c,'Preview regeneration must retain the saved rich-text profile exactly.');
  System.assert(current.sugati__SB_Itinerary_Description__c.contains('href="https://example.com/property"'));
  System.assert(current.sugati__SB_Itinerary_Description__c.contains('Explore the property'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Superior Double');current=read(r.Id);
  System.assertEquals(true,current.IWB_At_A_Glance_Managed__c);System.assertEquals(1,current.sugati__SB_Itinerary_At_A_Glance__c.countMatches('Room type:'));System.assert(current.sugati__SB_Itinerary_At_A_Glance__c.contains('Superior Double'));
  System.assertEquals(savedFull.substringAfter('</p>'),current.sugati__SB_Itinerary_Description__c.substringAfter('</p>'),'Room edits must retain the whole saved profile and hyperlink.');
 }
 @IsTest static void clockFormats(){System.assertEquals('12:00 AM',IWBItineraryGlance.clock('00:00'));System.assertEquals('12:00 PM',IWBItineraryGlance.clock('12:00'));System.assertEquals('3:15 PM',IWBItineraryGlance.clock('15:15:00.000Z'));System.assertEquals('9:30 AM',IWBItineraryGlance.clock('9:30 am'));System.assertEquals('',IWBItineraryGlance.clock('25:00'));}
 // Dec 11 2026: wording for transfers, trains, check-out and tours (trip 006P100000gIMpvIAG showed "Transfer: Rome.").
 private static sugati__Supplier_Booking__c glanceOf(Id id){return [SELECT sugati__SB_Itinerary_At_A_Glance__c FROM sugati__Supplier_Booking__c WHERE Id=:id];}
 @IsTest static void transportUsesFromToAndDepartureElseTheTitle(){
  Id trip=[SELECT Id FROM Opportunity LIMIT 1].Id,hotel=[SELECT Id FROM sugati__Supplier__c LIMIT 1].Id;
  sugati__Supplier__c station=new sugati__Supplier__c(Name='QA Station',sugati__S_Type__c='Hotel');insert station;
  List<sugati__Supplier_Booking__c> rows=new List<sugati__Supplier_Booking__c>{
   new sugati__Supplier_Booking__c(RecordTypeId=typ('Private_Road_Transfer'),sugati__SB_Opportunity__c=trip,sugati__SB_Itinerary_Title__c='Private car',sugati__S_SB_From_Supplier__c=hotel,sugati__S_SB_To_Supplier__c=station.Id,sugati__SB_From_Time__c='09:30'),
   new sugati__Supplier_Booking__c(RecordTypeId=typ('Transfer'),sugati__SB_Opportunity__c=trip,sugati__SB_Itinerary_Title__c='Taxi: hotel → Roma Termini'),
   new sugati__Supplier_Booking__c(RecordTypeId=typ('Rail'),sugati__SB_Opportunity__c=trip,sugati__SB_Itinerary_Title__c='Frecciarossa',sugati__SB_From_Time__c='14:05'),
   new sugati__Supplier_Booking__c(RecordTypeId=typ('Private_Speed_Boat_Transfer'),sugati__SB_Opportunity__c=trip,sugati__S_SB_To_Supplier__c=station.Id)
  };
  insert rows;
  System.assertEquals('<p>Private transfer: Preview QA Hotel → QA Station · departs 9:30 AM.</p>',glanceOf(rows[0].Id).sugati__SB_Itinerary_At_A_Glance__c);
  System.assertEquals('<p>Taxi: hotel → Roma Termini.</p>',glanceOf(rows[1].Id).sugati__SB_Itinerary_At_A_Glance__c.unescapeHtml4());
  // On insert IWB_Row_Text_Defaults titles a bare rail line "Train": never "Train: Train".
  System.assertEquals('<p>Train · departs 2:05 PM.</p>',glanceOf(rows[2].Id).sugati__SB_Itinerary_At_A_Glance__c);
  update new sugati__Supplier_Booking__c(Id=rows[2].Id,sugati__SB_Itinerary_Title__c='Frecciarossa: Roma Termini → Firenze S.M. Novella');
  System.assertEquals('<p>Frecciarossa: Roma Termini → Firenze S.M. Novella · departs 2:05 PM.</p>',glanceOf(rows[2].Id).sugati__SB_Itinerary_At_A_Glance__c.unescapeHtml4());
  System.assertEquals('<p>Water transfer to QA Station.</p>',glanceOf(rows[3].Id).sugati__SB_Itinerary_At_A_Glance__c);
 }
 @IsTest static void checkOutNamesTheHotelWhoseStayEnds(){
  sugati__Supplier_Booking__c stay=make('Accommodation');
  sugati__Supplier_Booking__c out=new sugati__Supplier_Booking__c(RecordTypeId=typ('Check_Out'),sugati__SB_Opportunity__c=stay.sugati__SB_Opportunity__c,sugati__SB_Itinerary_Title__c='Check Out Day',sugati__SB_From_Date__c=Date.today().addDays(63));
  insert out;
  System.assertEquals('<p>Check out of Preview QA Hotel.</p>',glanceOf(out.Id).sugati__SB_Itinerary_At_A_Glance__c);
  sugati__Supplier_Booking__c later=new sugati__Supplier_Booking__c(RecordTypeId=typ('Check_Out'),sugati__SB_Opportunity__c=stay.sugati__SB_Opportunity__c,sugati__SB_Itinerary_Title__c='Check Out Day',sugati__SB_From_Date__c=Date.today().addDays(90));
  insert later;
  System.assertEquals('<p>Check out of your hotel.</p>',glanceOf(later.Id).sugati__SB_Itinerary_At_A_Glance__c,'No stay ends that day: never the line title.');
 }
 @IsTest static void unreviewedClientTextDoesNotReleaseTourLogistics(){
  sugati__Supplier_Booking__c r=make('Excursion');
  String full='<p>Complete selected experience.</p><p>Meeting point: private QA lobby. Guide: QA private guide. Contact number: +1 202 555 0147. Suggested tip: QA amount.</p>';
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_Description__c=full);
  String view=glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c;
  System.assert(!view.contains('private QA lobby'),view);System.assert(!view.contains('QA private guide'),view);System.assert(!view.contains('202 555'),view);System.assert(!view.contains('Suggested tip'),view);
  System.assertEquals(full,read(r.Id).sugati__SB_Itinerary_Description__c,'Preview changes must not rewrite full public descriptions.');
 }
 @IsTest static void teamAppGuideWinsAndOutlineTracksIt(){
  sugati__Supplier_Booking__c r=make('Excursion');
  update new sugati__Supplier_Booking__c(Id=r.Id,IWB_Guide_Name__c='App QA Guide',sugati__SB_Name_Of_Driver__c='Legacy QA Guide',sugati__SB_Phone_No__c='+12025550147',sugati__SB_Pickup_Point__c='QA north entrance',sugati__SB_From_Time__c='09:15',sugati__SB_To_Time__c='12:15');
  String before=glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c;
  System.assert(before.contains('Proposed time:</strong> 9:15 AM'));System.assert(before.contains('12:15 PM'));System.assert(before.contains('<strong>Guide name:</strong> App QA Guide'),before);System.assert(!before.contains('Legacy QA Guide'),before);System.assert(before.contains('<strong>Contact number:</strong> +12025550147'));System.assert(before.contains('<strong>Meeting point:</strong> QA north entrance'));System.assert(!before.contains('Confirmation:'));
  approve(r.Id);String view=glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c;
  System.assert(view.contains('<strong>Guide name:</strong> App QA Guide'),view);System.assert(!view.contains('Legacy QA Guide'),view);
  System.assert(view.contains('<strong>Contact number:</strong> +12025550147'));System.assert(view.contains('<strong>Meeting point:</strong> QA north entrance'));
  System.assert(!view.contains('Explore historic streets'),'Released outline should be compact rather than repeat experience copy.');
  System.assertEquals('<p>Complete selected experience.</p>',read(r.Id).sugati__SB_Itinerary_Description__c);
  update new sugati__Supplier_Booking__c(Id=r.Id,IWB_Guide_Name__c='Updated App QA Guide');
  System.assert(glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Updated App QA Guide'));
  update new sugati__Supplier_Booking__c(Id=r.Id,IWB_Guide_Name__c=null);view=glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c;
  System.assert(view.contains('Legacy QA Guide'),'Retain legacy excursion guide fallback.');
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Name_Of_Driver__c=null,sugati__SB_Phone_No__c=null,sugati__SB_Pickup_Point__c=null);view=glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c;
  System.assert(!view.contains('Guide name:'));System.assert(!view.contains('Contact number:'));System.assert(!view.contains('Meeting point:'));
  update new sugati__Supplier_Booking__c(Id=r.Id,Publish_Final_Details__c=false);System.assert(!glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c.contains('Confirmation:'));
 }
 @IsTest static void tourCustomPreviewAndManualDraftRemainReviewed(){
  sugati__Supplier_Booking__c r=make('Excursion');
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_At_A_Glance__c='<p>Custom approved outline.</p>',Final_Details_Manual__c=true,Final_Details_Draft__c='<p>Manually reviewed private details.</p>');
  update new sugati__Supplier_Booking__c(Id=r.Id,IWB_Guide_Name__c='App QA Guide');
  System.assertEquals('<p>Custom approved outline.</p>',glanceOf(r.Id).sugati__SB_Itinerary_At_A_Glance__c);
  System.assertEquals('<p>Manually reviewed private details.</p>',[SELECT Final_Details_Draft__c FROM sugati__Supplier_Booking__c WHERE Id=:r.Id].Final_Details_Draft__c);
 }
 @IsTest static void appGuideDoesNotChangeTransferDriverRecipe(){
  sugati__Supplier_Booking__c r=make('Private_Road_Transfer');
  update new sugati__Supplier_Booking__c(Id=r.Id,IWB_Guide_Name__c='Tour-only QA Name',sugati__SB_Name_Of_Driver__c='QA Car Driver');
  String draft=[SELECT Final_Details_Draft__c FROM sugati__Supplier_Booking__c WHERE Id=:r.Id].Final_Details_Draft__c;
  System.assert(draft.contains('QA Car Driver'),draft);System.assert(!draft.contains('Tour-only QA Name'),draft);
 }
 @IsTest static void helpers(){
  System.assert(IWBItineraryGlance.oldDefault('<p>Transfer: Rome.</p>'));
  System.assert(IWBItineraryGlance.oldDefault('<p>International flight.</p>'));
  System.assert(IWBItineraryGlance.oldDefault('<p>Check out of Check Out Day before continuing your journey.</p>'));
  System.assert(!IWBItineraryGlance.oldDefault('<p>Train: Roma Termini → Firenze S.M. Novella.</p>'));
  System.assert(!IWBItineraryGlance.oldDefault('<p>Taxi to the station, then the 9:10 train.</p>'));
  System.assertEquals('',IWBItineraryGlance.fromClientText('<p>No details here.</p>','Meeting point'));
  System.assertEquals('Piazza San Marco',IWBItineraryGlance.fromClientText('<p>Meeting point: Piazza San Marco.</p><p>Wear good shoes.</p>','Meeting point'));
  // Night is a formula: build the stay as a query would return it.
  sugati__Supplier_Booking__c stay=(sugati__Supplier_Booking__c)JSON.deserialize('{"sugati__SB_Day__c":2,"sugati__SB_Night__c":3,"sugati__SB_Itinerary_Title__c":"Glimpse Hotel (3 nights)"}',sugati__Supplier_Booking__c.class);
  System.assertEquals('Glimpse Hotel',IWBItineraryGlance.hotelLeft(new sugati__Supplier_Booking__c(sugati__SB_Day__c=5),new List<sugati__Supplier_Booking__c>{stay}));
  System.assertEquals('',IWBItineraryGlance.hotelLeft(new sugati__Supplier_Booking__c(sugati__SB_Day__c=4),new List<sugati__Supplier_Booking__c>{stay}));
 }
}