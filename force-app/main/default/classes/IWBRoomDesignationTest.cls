@IsTest private class IWBRoomDesignationTest {
 @TestSetup static void setup(){
  insert new PermissionSetAssignment(AssigneeId=UserInfo.getUserId(),PermissionSetId=[SELECT Id FROM PermissionSet WHERE Name='IWB_Room_Designation_Builder' LIMIT 1].Id);
  System.runAs(new User(Id=UserInfo.getUserId())){
  Account account=new Account(Name='Room designation QA');insert account;
  Opportunity trip=new Opportunity(Name='Room designation QA',AccountId=account.Id,StageName='Enquiry',CloseDate=Date.today());insert trip;
  List<sugati__Supplier__c> hotels=new List<sugati__Supplier__c>{new sugati__Supplier__c(Name='Room QA Hotel',sugati__S_Type__c='Hotel',sugati__S_Description__c='<p>Saved source hotel profile.</p>'),new sugati__Supplier__c(Name='Other Room QA Hotel',sugati__S_Type__c='Hotel')};insert hotels;
  insert new List<sugati__Room_Type__c>{
   new sugati__Room_Type__c(sugati__RT_Name__c='Deluxe QA',sugati__RT_Description__c='Verified QA room style.\nHotel-specific details.',sugati__RT_Supplier__c=hotels[0].Id),
   new sugati__Room_Type__c(sugati__RT_Name__c='Suite QA',sugati__RT_Description__c='Verified QA suite style.',sugati__RT_Supplier__c=hotels[0].Id),
   new sugati__Room_Type__c(sugati__RT_Name__c='Blank description QA',sugati__RT_Supplier__c=hotels[0].Id),
   new sugati__Room_Type__c(sugati__RT_Name__c='Other hotel deluxe QA',sugati__RT_Description__c='Wrong hotel description.',sugati__RT_Supplier__c=hotels[1].Id)};
  Id accommodationType=Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Accommodation').getRecordTypeId();
  sugati__Supplier_Booking__c stay=new sugati__Supplier_Booking__c(RecordTypeId=accommodationType,sugati__SB_Opportunity__c=trip.Id,sugati__SB_Supplier__c=hotels[0].Id,sugati__SB_Itinerary_Title__c='Room QA Hotel',sugati__SB_Day__c=2,sugati__SB_Duration__c=3,sugati__SB_From_Date__c=Date.today().addDays(30),sugati__SB_To_Date__c=Date.today().addDays(33));insert stay;
  update new sugati__Supplier_Booking__c(Id=stay.Id,sugati__SB_Itinerary_Description__c='<p>Selected hotel profile.</p>',sugati__SB_Itinerary_At_A_Glance__c='<p><b>Room QA Hotel</b></p><p>Selected hotel profile.</p>');
 }
 }
 static sugati__Supplier_Booking__c stay(){return [SELECT Id,sugati__SB_Opportunity__c,sugati__SB_Supplier__c,sugati__SB_Itinerary_Description__c,sugati__SB_Itinerary_At_A_Glance__c,sugati__SB_Room_Type__c,sugati__SB_Selected_Room_Type__c,IWB_Room_Section__c,sugati__SB_Duration__c,Is_Task__c,Publish_Final_Details__c,sugati__S_SB_Final_Message__c FROM sugati__Supplier_Booking__c LIMIT 1];}
 static Id room(String name){return [SELECT Id FROM sugati__Room_Type__c WHERE sugati__RT_Name__c=:name LIMIT 1].Id;}
 static void denied(Id context,Id booking,Id rt,String contains){Boolean blocked=false;try{IWBRoomDesignation.populate(context,booking,rt);}catch(AuraHandledException e){blocked=true;System.assert(e.getMessage().contains(contains),e.getMessage());}System.assert(blocked,'Expected a safe refusal.');}
 @IsTest static void correctRoomRepeatReplaceRemoveAndProtectedState(){System.runAs(new User(Id=UserInfo.getUserId())){
  sugati__Supplier_Booking__c r=stay();Id deluxe=room('Deluxe QA');
  Integer tasks=[SELECT count() FROM Task];Integer images=[SELECT count() FROM sugati__SupplierBookingImage__c];
  String src=[SELECT sugati__S_Description__c FROM sugati__Supplier__c WHERE Id=:r.sugati__SB_Supplier__c].sugati__S_Description__c;
  Test.startTest();IWBRoomDesignation.populate(r.sugati__SB_Opportunity__c,r.Id,deluxe);String first=stay().sugati__SB_Itinerary_Description__c;
  System.assert(first.startsWith('<p><b>Room Designation</b>'));System.assert(first.contains('Verified QA room style.'));System.assert(first.endsWith('<p>Selected hotel profile.</p>'));
  System.assertEquals('<p><b>Room QA Hotel</b></p>'+first,stay().sugati__SB_Itinerary_At_A_Glance__c);
  IWBRoomDesignation.populate(r.sugati__SB_Opportunity__c,r.Id,deluxe);System.assertEquals(first,stay().sugati__SB_Itinerary_Description__c,'Repeat Populate must not duplicate the room.');
  IWBRoomDesignation.populate(r.sugati__SB_Opportunity__c,r.Id,room('Suite QA'));System.assert(!stay().sugati__SB_Itinerary_Description__c.contains('Deluxe QA'));System.assert(stay().sugati__SB_Itinerary_Description__c.contains('Suite QA'));
  IWBRoomDesignation.populate(r.sugati__SB_Opportunity__c,r.Id,null);Test.stopTest();
  sugati__Supplier_Booking__c after=stay();System.assertEquals(r.sugati__SB_Itinerary_Description__c,after.sugati__SB_Itinerary_Description__c);System.assertEquals(r.sugati__SB_Itinerary_At_A_Glance__c,after.sugati__SB_Itinerary_At_A_Glance__c);System.assertEquals(null,after.sugati__SB_Selected_Room_Type__c);
  System.assertEquals(r.sugati__SB_Duration__c,after.sugati__SB_Duration__c);System.assertEquals(r.Is_Task__c,after.Is_Task__c);System.assertEquals(false,after.Publish_Final_Details__c);System.assertEquals(null,after.sugati__S_SB_Final_Message__c);
  System.assertEquals('Enquiry',[SELECT StageName FROM Opportunity WHERE Id=:r.sugati__SB_Opportunity__c].StageName);System.assertEquals(tasks,[SELECT count() FROM Task]);System.assertEquals(images,[SELECT count() FROM sugati__SupplierBookingImage__c]);System.assertEquals(src,[SELECT sugati__S_Description__c FROM sugati__Supplier__c WHERE Id=:r.sugati__SB_Supplier__c].sugati__S_Description__c);
 }
}
 @IsTest static void blocksWrongHotelAndMissingDescription(){System.runAs(new User(Id=UserInfo.getUserId())){sugati__Supplier_Booking__c r=stay();denied(r.sugati__SB_Opportunity__c,r.Id,room('Other hotel deluxe QA'),'does not belong');denied(r.sugati__SB_Opportunity__c,r.Id,room('Blank description QA'),'missing');System.assertEquals(r.sugati__SB_Itinerary_Description__c,stay().sugati__SB_Itinerary_Description__c);}
}
 @IsTest static void blocksWrongTripAndNonHotel(){System.runAs(new User(Id=UserInfo.getUserId())){sugati__Supplier_Booking__c r=stay();Opportunity other=new Opportunity(Name='Other trip',StageName='Enquiry',CloseDate=Date.today());insert other;denied(other.Id,r.Id,room('Deluxe QA'),'on this trip');update new sugati__Supplier_Booking__c(Id=r.Id,RecordTypeId=Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Excursion').getRecordTypeId());denied(r.sugati__SB_Opportunity__c,r.Id,room('Deluxe QA'),'accommodation');}
}
 @IsTest static void blocksEditedCopyAndMismatchedOverview(){System.runAs(new User(Id=UserInfo.getUserId())){sugati__Supplier_Booking__c r=stay();IWBRoomDesignation.populate(r.Id,r.Id,room('Deluxe QA'));update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Itinerary_Description__c='<p>Manual replacement.</p>');denied(r.Id,r.Id,room('Suite QA'),'edited or replaced');update new sugati__Supplier_Booking__c(Id=r.Id,IWB_Room_Section__c=null,sugati__SB_Itinerary_Description__c='<p>New hotel text.</p>');denied(r.Id,r.Id,room('Suite QA'),'Overview and Day by Day differ');}
}
 @IsTest static void optionsStayHotelSpecificAndArchiveBlocked(){System.runAs(new User(Id=UserInfo.getUserId())){sugati__Supplier_Booking__c r=stay();List<IWBRoomDesignation.Stay> options=IWBRoomDesignation.getStays(r.sugati__SB_Opportunity__c);System.assertEquals(1,options.size());System.assertEquals([SELECT count() FROM sugati__Room_Type__c WHERE sugati__RT_Supplier__c=:r.sugati__SB_Supplier__c],options[0].rooms.size());for(IWBRoomDesignation.RoomOption option:options[0].rooms)System.assertNotEquals('Other hotel deluxe QA',option.name);System.assertEquals(1,IWBRoomDesignation.getStays(r.Id).size());update new sugati__Supplier__c(Id=r.sugati__SB_Supplier__c,sugati__S_Archive__c=true);System.assertEquals(0,IWBRoomDesignation.getStays(r.Id)[0].rooms.size());denied(r.Id,r.Id,room('Deluxe QA'),'active hotel');try{IWBRoomDesignation.getStays(null);System.assert(false);}catch(AuraHandledException e){}try{IWBRoomDesignation.getStays(r.sugati__SB_Supplier__c);System.assert(false);}catch(AuraHandledException e){}}
}
 @IsTest static void richDescriptionPreservedWithoutRoomMedia(){System.runAs(new User(Id=UserInfo.getUserId())){
  sugati__Supplier_Booking__c r=stay();Id rt=room('Deluxe QA');
  update new sugati__Room_Type__c(Id=rt,sugati__RT_Description__c='<p>Room text.</p><img src="https://example.com/room.jpg">');
  denied(r.Id,r.Id,rt,'embedded media');
  String roomText='<p>Verified room style &amp; details.</p><ul><li>'+'Saved room description. '.repeat(40)+'</li></ul>';
  update new sugati__Room_Type__c(Id=rt,sugati__RT_Description__c=roomText);
  String savedSource=[SELECT sugati__RT_Description__c FROM sugati__Room_Type__c WHERE Id=:rt].sugati__RT_Description__c;
  IWBRoomDesignation.populate(r.Id,r.Id,rt);
  String text=stay().sugati__SB_Itinerary_Description__c;
  System.assert(text.contains(savedSource),text);System.assert(!text.contains('&lt;p&gt;'),text);
  System.assert(text.contains('Saved room description. Saved room description.'),text);
  System.assertEquals(savedSource,[SELECT sugati__RT_Description__c FROM sugati__Room_Type__c WHERE Id=:rt].sugati__RT_Description__c,'Room source must remain unchanged.');
 }}
 @IsTest static void publishedFinalDetailsBlockRoomChanges(){System.runAs(new User(Id=UserInfo.getUserId())){
  sugati__Supplier_Booking__c r=stay();update new Opportunity(Id=r.sugati__SB_Opportunity__c,StageName='Contract Signed');update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Booking_Status__c='Booked');
  IWBFinalDetails.saveDetails(r.Id,'<p>Your confirmed test hotel details.</p>',true);System.assertEquals(true,stay().Publish_Final_Details__c);
  denied(r.sugati__SB_Opportunity__c,r.Id,room('Deluxe QA'),'Final details are already published');
 }
}

 @IsTest static void clearsTheRoomTextSuppressFlagAfterPopulating(){System.runAs(new User(Id=UserInfo.getUserId())){
  // populate() stands IWBHotelRoomText down for its own write. If the flag ever leaked, the
  // room line would silently stop being maintained for the rest of the transaction.
  sugati__Supplier_Booking__c r=stay();Id deluxe=room('Deluxe QA');
  Test.startTest();
  IWBRoomDesignation.populate(r.sugati__SB_Opportunity__c,r.Id,deluxe);
  System.assertEquals(false,IWBHotelRoomText.suppress,'populate must clear the flag on success.');
  // Populating again replaces the tracked section rather than being refused; the flag must
  // still be clear afterwards.
  IWBRoomDesignation.populate(r.sugati__SB_Opportunity__c,r.Id,deluxe);
  System.assertEquals(false,IWBHotelRoomText.suppress,'a repeat populate must also clear the flag.');
  // With the flag clear, the trigger resumes maintaining the room line on ordinary saves.
  update new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Room_Type__c='Junior QA');
  System.assert(stay().sugati__SB_Itinerary_Description__c.contains('Junior QA'),'Normal room-line maintenance must resume.');
  Test.stopTest();
 }}
}
