@IsTest private class IWBHotelRoomTextTest {
 static Id typ(String name){return Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get(name).getRecordTypeId();}
 @TestSetup static void setup(){
  Account a=new Account(Name='Native Room Type QA');insert a;
  Opportunity trip=new Opportunity(Name='Native Room Type QA',AccountId=a.Id,StageName='Enquiry',CloseDate=Date.today());insert trip;
  sugati__Supplier__c hotel=new sugati__Supplier__c(Name='Native Room QA Hotel',sugati__S_Type__c='Hotel',sugati__S_Description__c='<p>Original hotel profile.</p>');insert hotel;
 }
 static sugati__Supplier_Booking__c createStay(String room){
  sugati__Supplier_Booking__c r=new sugati__Supplier_Booking__c(RecordTypeId=typ('Accommodation'),sugati__SB_Opportunity__c=[SELECT Id FROM Opportunity LIMIT 1].Id,sugati__SB_Supplier__c=[SELECT Id FROM sugati__Supplier__c LIMIT 1].Id,sugati__SB_Itinerary_Title__c='Native Room QA Hotel',sugati__SB_From_Date__c=Date.today().addDays(30),sugati__SB_To_Date__c=Date.today().addDays(33),sugati__SB_Duration__c=3,sugati__SB_Room_Type__c=room);insert r;
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_Description__c='<p>Selected hotel profile.</p>',sugati__SB_Itinerary_At_A_Glance__c='<p><b>Native Room QA Hotel</b></p><p>Selected hotel profile.</p>');return read(r.Id);
 }
 static sugati__Supplier_Booking__c read(Id id){return [SELECT Id,sugati__SB_Room_Type__c,sugati__SB_Selected_Room_Type__c,sugati__SB_Itinerary_Description__c,sugati__SB_Itinerary_At_A_Glance__c,sugati__SB_Opportunity__c,sugati__SB_Supplier__c,sugati__SB_From_Date__c,sugati__SB_To_Date__c,sugati__SB_Duration__c,sugati__SB_Cost__c,sugati__SB_Sell__c,Is_Task__c,Publish_Final_Details__c,sugati__S_SB_Final_Message__c FROM sugati__Supplier_Booking__c WHERE Id=:id];}
 @IsTest static void typedRoomChangeClearAndRepeat(){
  sugati__Supplier_Booking__c r=createStay('Deluxe Room');String line='<p><strong>Room type:</strong> Deluxe Room</p>';
  System.assertEquals(line+'<p>Selected hotel profile.</p>',r.sugati__SB_Itinerary_Description__c);System.assertEquals('<p><b>Native Room QA Hotel</b></p>'+r.sugati__SB_Itinerary_Description__c,r.sugati__SB_Itinerary_At_A_Glance__c);System.assertEquals(null,r.sugati__SB_Selected_Room_Type__c,'No room catalog is required.');
  String previous=r.sugati__SB_Itinerary_Description__c;update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Deluxe Room');System.assertEquals(previous,read(r.Id).sugati__SB_Itinerary_Description__c);
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Junior Suite');r=read(r.Id);System.assert(r.sugati__SB_Itinerary_Description__c.contains('Junior Suite'));System.assert(!r.sugati__SB_Itinerary_Description__c.contains('Deluxe Room'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c=null);r=read(r.Id);System.assertEquals('<p>Selected hotel profile.</p>',r.sugati__SB_Itinerary_Description__c);System.assertEquals('<p><b>Native Room QA Hotel</b></p><p>Selected hotel profile.</p>',r.sugati__SB_Itinerary_At_A_Glance__c);
 }
 @IsTest static void blankAndCloneHaveNoStaleRoom(){
  sugati__Supplier_Booking__c r=createStay(null);System.assert(!r.sugati__SB_Itinerary_Description__c.contains('Room type:'));
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Deluxe Room');r=read(r.Id);
  sugati__Supplier_Booking__c copied=new sugati__Supplier_Booking__c(RecordTypeId=typ('Accommodation'),sugati__SB_Opportunity__c=r.sugati__SB_Opportunity__c,sugati__SB_Supplier__c=r.sugati__SB_Supplier__c,sugati__SB_Itinerary_Description__c=r.sugati__SB_Itinerary_Description__c,sugati__SB_Itinerary_At_A_Glance__c=r.sugati__SB_Itinerary_At_A_Glance__c);insert copied;
  copied=read(copied.Id);System.assert(!copied.sugati__SB_Itinerary_Description__c.contains('Deluxe Room'));System.assert(!copied.sugati__SB_Itinerary_At_A_Glance__c.contains('Room type:'));
 }
 @IsTest static void nativeFieldDoesNotPublishBookOrChangeHotel(){
  sugati__Supplier_Booking__c r=createStay(null);Integer tasks=[SELECT count() FROM Task];Integer images=[SELECT count() FROM sugati__SupplierBookingImage__c];String profile=[SELECT sugati__S_Description__c FROM sugati__Supplier__c WHERE Id=:r.sugati__SB_Supplier__c].sugati__S_Description__c;
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Superior Twin');sugati__Supplier_Booking__c after=read(r.Id);
  for(String fieldName:new List<String>{'sugati__SB_Supplier__c','sugati__SB_From_Date__c','sugati__SB_To_Date__c','sugati__SB_Duration__c','sugati__SB_Cost__c','sugati__SB_Sell__c','Is_Task__c','Publish_Final_Details__c','sugati__S_SB_Final_Message__c'})System.assertEquals(r.get(fieldName),after.get(fieldName),fieldName);
  System.assertEquals('Enquiry',[SELECT StageName FROM Opportunity WHERE Id=:r.sugati__SB_Opportunity__c].StageName);System.assertEquals(tasks,[SELECT count() FROM Task]);System.assertEquals(images,[SELECT count() FROM sugati__SupplierBookingImage__c]);System.assertEquals(profile,[SELECT sugati__S_Description__c FROM sugati__Supplier__c WHERE Id=:r.sugati__SB_Supplier__c].sugati__S_Description__c);
 }
 @IsTest static void sourceRefreshAndDifferentOverviewPreserved(){
  sugati__Supplier_Booking__c r=createStay('Deluxe');update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_Description__c='<p>New source-backed hotel profile.</p>',sugati__SB_Itinerary_At_A_Glance__c='<p>Custom hotel outline.</p>');r=read(r.Id);System.assert(r.sugati__SB_Itinerary_Description__c.contains('New source-backed hotel profile.'));System.assert(r.sugati__SB_Itinerary_Description__c.contains('Room type:</strong> Deluxe'));System.assert(r.sugati__SB_Itinerary_At_A_Glance__c.contains('Custom hotel outline.'));
 }
 @IsTest static void nonHotelsBulkAndEscaping(){
  Id trip=[SELECT Id FROM Opportunity LIMIT 1].Id;List<sugati__Supplier_Booking__c> rows=new List<sugati__Supplier_Booking__c>();
  for(Integer n=0;n<25;n++)rows.add(new sugati__Supplier_Booking__c(RecordTypeId=typ('Accommodation'),sugati__SB_Opportunity__c=trip,sugati__SB_Room_Type__c='Deluxe & balcony',sugati__SB_Itinerary_Description__c='<p>Hotel profile.</p>'));
  Test.startTest();insert rows;Test.stopTest();for(sugati__Supplier_Booking__c r:[SELECT sugati__SB_Itinerary_Description__c FROM sugati__Supplier_Booking__c WHERE Id IN :rows])System.assert(r.sugati__SB_Itinerary_Description__c.contains('Deluxe &amp; balcony'));
  sugati__Supplier_Booking__c excursion=new sugati__Supplier_Booking__c(RecordTypeId=typ('Excursion'),sugati__SB_Room_Type__c='Room text must stay out',sugati__SB_Itinerary_Description__c='<p>Tour profile.</p>');IWBHotelRoomText.apply(new List<sugati__Supplier_Booking__c>{excursion});System.assertEquals('<p>Tour profile.</p>',excursion.sugati__SB_Itinerary_Description__c);
  sugati__Supplier_Booking__c escaped=new sugati__Supplier_Booking__c(RecordTypeId=typ('Accommodation'),sugati__SB_Room_Type__c='<Deluxe>',sugati__SB_Itinerary_Description__c='<p>Hotel.</p>');IWBHotelRoomText.apply(new List<sugati__Supplier_Booking__c>{escaped});System.assert(escaped.sugati__SB_Itinerary_Description__c.contains('&lt;Deluxe&gt;'));
 }
 @IsTest static void suppressStandsDownForAControlledWrite(){
  // IWBRoomDesignation composes the itinerary copy itself and asserts byte-equality after
  // saving, so this trigger must not normalise the same fields during that save.
  sugati__Supplier_Booking__c r=createStay('Deluxe Room');
  System.assert(r.sugati__SB_Itinerary_Description__c.contains('Room type:'),'Baseline: the trigger normally adds the room line.');
  try{
   IWBHotelRoomText.suppress=true;
   update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_Description__c='<p>Composed elsewhere.</p>',sugati__SB_Itinerary_At_A_Glance__c='<p>Outline composed elsewhere.</p>');
  }finally{IWBHotelRoomText.suppress=false;}
  sugati__Supplier_Booking__c saved=read(r.Id);
  System.assertEquals('<p>Composed elsewhere.</p>',saved.sugati__SB_Itinerary_Description__c,'Suppressed: the caller value must survive untouched.');
  System.assertEquals('<p>Outline composed elsewhere.</p>',saved.sugati__SB_Itinerary_At_A_Glance__c,'Suppressed: the outline must survive untouched.');

  // And the flag is off by default, so ordinary saves still normalise.
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Junior Suite');
  System.assert(read(r.Id).sugati__SB_Itinerary_Description__c.contains('Junior Suite'),'Unsuppressed: normal behaviour resumes.');
 }
 @IsTest static void suppressDefaultsOff(){
  System.assertEquals(false,IWBHotelRoomText.suppress,'The flag must default off so a stray set cannot disable the trigger org-wide.');
 }
}
