/** Display the existing accommodation Room Type text in public itinerary copy. */
public class IWBHotelRoomText {
 /**
  * Set while IWBRoomDesignation performs its own controlled write.
  *
  * That class composes the description and Daily Outline itself, saves them, and then
  * asserts the saved values are byte-identical to what it wrote. This trigger normalises
  * the same two fields on every before-update - stripping the "Room type:" line and
  * re-prepending a freshly built one - so without this flag the two always disagree and
  * populate() fails with "Sugati replaced the hotel copy", blaming the managed package for
  * something one of our own triggers did. Only IWBRoomDesignation should set this, and it
  * always clears it in a finally block.
  */
 public static Boolean suppress=false;
 private static final Pattern OWN_LINE=Pattern.compile('(?is)<p>\\s*<(?:b|strong)>\\s*Room type:\\s*</(?:b|strong)>[^<]*</p>');
 public static void apply(List<sugati__Supplier_Booking__c> rows){
  if(suppress)return;
  IWBItineraryGlance.prepare(rows);
  // Decide custom-vs-managed previews before the legacy room mirror touches the outline.
  IWBItineraryGlance.apply(rows, Trigger.isInsert == true ? null : Trigger.oldMap);
  Id accommodation=Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosByDeveloperName().get('Accommodation').getRecordTypeId();
  for(sugati__Supplier_Booking__c row:rows){
   if(row.RecordTypeId!=accommodation)continue;
   String body=stripRoom(row.sugati__SB_Itinerary_Description__c);
   String outline=stripRoom(row.sugati__SB_Itinerary_At_A_Glance__c);
   String room=String.isBlank(row.sugati__SB_Room_Type__c)?'':row.sugati__SB_Room_Type__c.trim();
   String line=room==''?'':'<p><strong>Room type:</strong> '+room.escapeHtml4()+'</p>';
   String updatedBody=line+(body==null?'':body);
   if(updatedBody=='')updatedBody=null;
   String updatedOutline=row.IWB_At_A_Glance_Managed__c==true ? row.sugati__SB_Itinerary_At_A_Glance__c : outline;
   if(line!='' && row.IWB_At_A_Glance_Managed__c!=true){
    if(!String.isBlank(body) && !String.isBlank(outline) && outline.contains(body)){
     Integer at=outline.indexOf(body);
     updatedOutline=outline.substring(0,at)+line+outline.substring(at);
    }else if(String.isBlank(outline)){
     String title=String.isBlank(row.sugati__SB_Itinerary_Title__c)?'':'<p><b>'+row.sugati__SB_Itinerary_Title__c.escapeHtml4()+'</b></p>';
     updatedOutline=title+updatedBody;
    }else{
     updatedOutline=line+outline;
    }
   }
   if((updatedBody!=null && updatedBody.length()>32768) || (updatedOutline!=null && updatedOutline.length()>32768)){
    row.sugati__SB_Room_Type__c.addError('The hotel itinerary text is too long to include Room Type. Shorten the hotel text before saving; no room details were truncated.');
    continue;
   }
   row.sugati__SB_Itinerary_Description__c=updatedBody;
   row.sugati__SB_Itinerary_At_A_Glance__c=updatedOutline;
  }
 }
 private static String stripRoom(String value){return value==null?null:OWN_LINE.matcher(value).replaceAll('');}
}