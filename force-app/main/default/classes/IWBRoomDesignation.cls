/** Hotel-specific room selection. Writes trip copies only, on an explicit Populate action. */
public with sharing class IWBRoomDesignation {
 public class RoomOption {
  @AuraEnabled public Id id;
  @AuraEnabled public String name;
  @AuraEnabled public String description;
  public RoomOption(sugati__Room_Type__c r){ id=r.Id;name=r.sugati__RT_Name__c;description=r.sugati__RT_Description__c; }
 }
 public class Stay {
  @AuraEnabled public Id id;
  @AuraEnabled public Id hotelId;
  @AuraEnabled public String title;
  @AuraEnabled public Decimal day;
  @AuraEnabled public Id selectedRoomId;
  @AuraEnabled public String roomName;
  @AuraEnabled public Boolean published;
  @AuraEnabled public List<RoomOption> rooms=new List<RoomOption>();
 }
 @AuraEnabled public static List<Stay> getStays(Id contextId){
  if(contextId==null)throw fail('Open a trip or accommodation item first.');
  String typ=contextId.getSObjectType().getDescribe().getName();
  if(typ!='Opportunity' && typ!='sugati__Supplier_Booking__c')throw fail('This control is for trips and accommodation items only.');
  List<sugati__Supplier_Booking__c> rows=[SELECT Id,sugati__SB_Itinerary_Title__c,sugati__SB_Day__c,sugati__SB_Selected_Room_Type__c,sugati__SB_Room_Type__c,sugati__SB_Supplier__c,sugati__S_SB_From_Supplier__c,Publish_Final_Details__c FROM sugati__Supplier_Booking__c WHERE (sugati__SB_Opportunity__c=:contextId OR Id=:contextId) AND RecordType.DeveloperName='Accommodation' WITH USER_MODE ORDER BY sugati__SB_Day__c,Id LIMIT 100];
  Set<Id> hotels=new Set<Id>();List<Stay> out=new List<Stay>();
  for(sugati__Supplier_Booking__c r:rows){Stay s=new Stay();s.id=r.Id;s.title=r.sugati__SB_Itinerary_Title__c;s.day=r.sugati__SB_Day__c;s.hotelId=hotelId(r);s.selectedRoomId=r.sugati__SB_Selected_Room_Type__c;s.roomName=r.sugati__SB_Room_Type__c;s.published=r.Publish_Final_Details__c;out.add(s);if(s.hotelId!=null)hotels.add(s.hotelId);}
  Map<Id,List<RoomOption>> options=new Map<Id,List<RoomOption>>();
  for(sugati__Room_Type__c rt:[SELECT Id,sugati__RT_Name__c,sugati__RT_Description__c,sugati__RT_Supplier__c FROM sugati__Room_Type__c WHERE sugati__RT_Supplier__c IN :hotels AND sugati__RT_Supplier__r.sugati__S_Archive__c=false WITH USER_MODE ORDER BY sugati__RT_Name__c,Id LIMIT 2000]){
   if(!options.containsKey(rt.sugati__RT_Supplier__c))options.put(rt.sugati__RT_Supplier__c,new List<RoomOption>());
   options.get(rt.sugati__RT_Supplier__c).add(new RoomOption(rt));
  }
  for(Stay s:out)if(options.containsKey(s.hotelId))s.rooms=options.get(s.hotelId);
  return out;
 }
 @AuraEnabled public static void populate(Id contextId,Id bookingId,Id roomId){
  if(contextId==null || bookingId==null)throw fail('A trip and accommodation item are required.');
  List<sugati__Supplier_Booking__c> found=[SELECT Id,RecordType.DeveloperName,sugati__SB_Opportunity__c,sugati__SB_Supplier__c,sugati__S_SB_From_Supplier__c,sugati__SB_Itinerary_Description__c,sugati__SB_Itinerary_At_A_Glance__c,IWB_Room_Section__c,sugati__SB_Opportunity__r.StageName,sugati__SB_From_Date__c,sugati__SB_To_Date__c,sugati__SB_Duration__c,sugati__SB_Cost__c,sugati__SB_Sell__c,sugati__SB_Selling_Price_Actual__c,sugati__SB_Booking_Status__c,Is_Task__c,Publish_Final_Details__c FROM sugati__Supplier_Booking__c WHERE Id=:bookingId WITH USER_MODE LIMIT 1];
  if(found.isEmpty())throw fail('Accommodation item is unavailable.');
  sugati__Supplier_Booking__c r=found[0];
  if(r.RecordType.DeveloperName!='Accommodation' || (contextId!=r.Id && contextId!=r.sugati__SB_Opportunity__c))throw fail('Select an accommodation item on this trip.');
  if(r.Publish_Final_Details__c)throw fail('Final details are already published. Use the reviewed final-details process before changing the room.');
  String block=null;String roomName=null;
  if(roomId!=null){
   Id hid=hotelId(r);if(hid==null)throw fail('Select the hotel before its room category.');
   List<sugati__Room_Type__c> matches=[SELECT Id,sugati__RT_Name__c,sugati__RT_Description__c,sugati__RT_Supplier__c,sugati__RT_Supplier__r.sugati__S_Archive__c FROM sugati__Room_Type__c WHERE Id=:roomId WITH USER_MODE LIMIT 1];
   if(matches.isEmpty() || matches[0].sugati__RT_Supplier__c!=hid || matches[0].sugati__RT_Supplier__r.sugati__S_Archive__c)throw fail('This room category does not belong to the selected active hotel.');
   sugati__Room_Type__c rt=matches[0];roomName=rt.sugati__RT_Name__c;
   if(String.isBlank(roomName) || String.isBlank(rt.sugati__RT_Description__c) || String.isBlank(rt.sugati__RT_Description__c.stripHtmlTags().unescapeHtml4().replace(' ',' ').trim()))throw fail('The saved room name or public description is missing. Ask the library owner to complete verified room details first. Nothing has been changed.');
   String roomHtml=rt.sugati__RT_Description__c;
   if(Pattern.compile('(?is)<\\s*(img|iframe|video|object|embed|script)\\b').matcher(roomHtml).find())throw fail('The saved room description contains embedded media. Ask the library owner to provide a text description; room photographs must be reviewed separately.');
   block='<p><b>Room Designation</b></p><p><b>'+roomName.escapeHtml4()+'</b></p>'+roomHtml+'<p>Proposed room category; subject to availability and hotel confirmation.</p>';
  }
  String old=String.isBlank(r.IWB_Room_Section__c)?'':r.IWB_Room_Section__c;
  String body=removeOwned(r.sugati__SB_Itinerary_Description__c,old);
  String overview=removeOwned(r.sugati__SB_Itinerary_At_A_Glance__c,old);
  if(String.isBlank(body) || String.isBlank(overview))throw fail('Complete the hotel description and Daily Outline before populating a room.');
  if(body.contains('<b>Room Designation</b>') || body.contains('<strong>Room Designation</strong>'))throw fail('An untracked Room Designation section is already present. Review it before populating.');
  String newBody=(block==null?'':block)+body;
  // Keep the original Overview heading and full hotel content; insert immediately before its description.
  if(!overview.contains(body))throw fail('Overview and Day by Day differ. Align the hotel descriptions before populating the room.');
  String newOverview=overview.replace(body,newBody);
  if(newBody.length()>32768 || newOverview.length()>32768 || (block!=null && block.length()>32768))throw fail('The room description is too long to fit safely. Ask the library owner to shorten it.');
  sugati__Supplier_Booking__c patch=new sugati__Supplier_Booking__c(Id=r.Id,sugati__SB_Selected_Room_Type__c=roomId,sugati__SB_Room_Type__c=roomName,IWB_Room_Section__c=block,sugati__SB_Itinerary_Description__c=newBody,sugati__SB_Itinerary_At_A_Glance__c=newOverview);
  String imagesBefore=JSON.serialize([SELECT Id,sugati__SBI_Attachement_Id__c,sugati__SBI_Order__c FROM sugati__SupplierBookingImage__c WHERE sugati__SBI_Supplier_Booking__c=:r.Id WITH USER_MODE ORDER BY Id]);
  Savepoint sp=Database.setSavepoint();
  try{
   // IWBHotelRoomText normalises these same two fields on before-update. We compose them
   // here deliberately and assert byte-equality below, so it must stand down for this save.
   IWBHotelRoomText.suppress=true;
   update as user patch;
   sugati__Supplier_Booking__c saved=[SELECT sugati__SB_Opportunity__r.StageName,sugati__SB_Supplier__c,sugati__S_SB_From_Supplier__c,sugati__SB_Opportunity__c,sugati__SB_From_Date__c,sugati__SB_To_Date__c,sugati__SB_Duration__c,sugati__SB_Cost__c,sugati__SB_Sell__c,sugati__SB_Selling_Price_Actual__c,sugati__SB_Booking_Status__c,Is_Task__c,Publish_Final_Details__c,sugati__SB_Itinerary_Description__c,sugati__SB_Itinerary_At_A_Glance__c FROM sugati__Supplier_Booking__c WHERE Id=:r.Id WITH USER_MODE LIMIT 1];
   if(saved.sugati__SB_Opportunity__r.StageName!=r.sugati__SB_Opportunity__r.StageName)throw fail('The trip stage changed while populating the room. No room changes were saved; review the booking workflow.');
   String imagesAfter=JSON.serialize([SELECT Id,sugati__SBI_Attachement_Id__c,sugati__SBI_Order__c FROM sugati__SupplierBookingImage__c WHERE sugati__SBI_Supplier_Booking__c=:r.Id WITH USER_MODE ORDER BY Id]);
   if(imagesAfter!=imagesBefore)throw fail('Sugati changed the hotel pictures while populating the room. No room changes were saved; review photo inheritance.');
   for(String fieldName:new List<String>{'sugati__SB_Supplier__c','sugati__S_SB_From_Supplier__c','sugati__SB_Opportunity__c','sugati__SB_From_Date__c','sugati__SB_To_Date__c','sugati__SB_Duration__c','sugati__SB_Cost__c','sugati__SB_Sell__c','sugati__SB_Selling_Price_Actual__c','sugati__SB_Booking_Status__c','Is_Task__c','Publish_Final_Details__c'}){
    if(saved.get(fieldName)!=r.get(fieldName))throw fail('Sugati changed another booking field while populating the room. No room changes were saved; ask your administrator to review the automation.');
   }
   if(saved.sugati__SB_Itinerary_Description__c!=newBody || saved.sugati__SB_Itinerary_At_A_Glance__c!=newOverview)throw fail('Sugati replaced the hotel copy while populating the room. No room changes were saved; review source inheritance.');
  }catch(Exception e){Database.rollback(sp);throw e;}
  finally{IWBHotelRoomText.suppress=false;}
 }
 private static String removeOwned(String value,String old){
  String v=value==null?'':value;
  if(!String.isBlank(old)){
   if(!v.contains(old))throw fail('The previously populated room section was edited or replaced. Review the saved hotel copy before changing it.');
   v=v.replace(old,'');
  }
  return v;
 }
 private static Id hotelId(sugati__Supplier_Booking__c r){return r.sugati__SB_Supplier__c!=null?r.sugati__SB_Supplier__c:r.sugati__S_SB_From_Supplier__c;}
 private static AuraHandledException fail(String text){AuraHandledException e=new AuraHandledException(text);e.setMessage(text);return e;}
}