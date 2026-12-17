/** Native-field previews. No DML, task actions, source edits or full-copy changes. */
public class IWBItineraryGlance {
 private static final Set<String> SUPPORTED=new Set<String>{'Accommodation','Excursion','Tour','City_Info','City_Guide','Lunch_your_choice','Dinner_your_choice','Breakfast_your_choice','Aperitivo_Time','Dinner_Reservation','Lunch_Reservation','Int_Flight','Dom_Flights','Rail','Ferry','Transfer','Private_Road_Transfer','Shared_Road_Transfer','Private_Speed_Boat_Transfer','Shared_Speed_Boat_Transfer','Private_Transfer_with_Excursion','Shared_Transfer_with_Excursion','Car_Hire','Check_Out','Free_Time','Days_at_Leisure','Own_Arrangement'};
 // Older generated wording (before Dec 11 2026): "Transfer: Rome.", "Train: Florence.", "Check out of Check Out Day
 // before continuing your journey." A line still showing one of these is ours to rewrite, never a hand edit.
 private static final Pattern OLD_TRANSPORT=Pattern.compile('^(?:Train|Ferry|International flight|Connecting flight|Rental car|Water transfer|Private transfer|Transfer)(?:: [^→]*)?\\.$');
 private static final Pattern OLD_CHECK_OUT=Pattern.compile('^Check out(?: of .+| in .+)? before continuing your journey\\.$');
 @TestVisible private static Boolean oldDefault(String value){String t=plain(value);return OLD_TRANSPORT.matcher(t).matches()||OLD_CHECK_OUT.matcher(t).matches();}
 private static final List<String> MONTHS=new List<String>{'Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'};
 public static void prepare(List<sugati__Supplier_Booking__c> rows){
  Map<Id,Schema.RecordTypeInfo> types=Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosById();
  for(sugati__Supplier_Booking__c r:rows)if(types.containsKey(r.RecordTypeId)&&SUPPORTED.contains(types.get(r.RecordTypeId).getDeveloperName())&&String.isBlank(plain(r.sugati__SB_Itinerary_At_A_Glance__c)))r.IWB_At_A_Glance_Managed__c=true;
 }
 public static void apply(List<sugati__Supplier_Booking__c> rows,Map<Id,SObject> oldRows){
  Map<Id,Schema.RecordTypeInfo> types=Schema.SObjectType.sugati__Supplier_Booking__c.getRecordTypeInfosById();
  Set<Id> acts=new Set<Id>(),sups=new Set<Id>(),places=new Set<Id>(),airports=new Set<Id>(),trips=new Set<Id>();
  List<sugati__Supplier_Booking__c> selected=new List<sugati__Supplier_Booking__c>();
  for(sugati__Supplier_Booking__c r:rows){
   if(!types.containsKey(r.RecordTypeId)||!SUPPORTED.contains(types.get(r.RecordTypeId).getDeveloperName()))continue;
   if(oldRows==null)r.IWB_At_A_Glance_Managed__c=true;
   if(r.IWB_At_A_Glance_Managed__c!=true&&oldDefault(r.sugati__SB_Itinerary_At_A_Glance__c))r.IWB_At_A_Glance_Managed__c=true;
   if(r.IWB_At_A_Glance_Managed__c!=true)continue;
   selected.add(r);acts.add(r.sugati__SB_What_to_do__c);sups.add(r.sugati__SB_Supplier__c);sups.add(r.sugati__S_SB_From_Supplier__c);sups.add(r.sugati__S_SB_To_Supplier__c);
   places.add(r.sugati__SB_Where_to_go__c);places.add(r.sugati__S_SB_To_Where_to_go__c);airports.add(r.sugati__SB_Departure_Airport_l__c);airports.add(r.sugati__SB_Arrival_Airport_l__c);trips.add(r.sugati__SB_Opportunity__c);
  }
  if(selected.isEmpty())return;
  Map<Id,sugati__Activity__c> aa=new Map<Id,sugati__Activity__c>([SELECT Id,Name,sugati__WH_Description__c,IWB_At_A_Glance_Summary__c FROM sugati__Activity__c WHERE Id IN :acts]);
  Map<Id,sugati__Supplier__c> ss=new Map<Id,sugati__Supplier__c>([SELECT Id,Name FROM sugati__Supplier__c WHERE Id IN :sups]);
  Map<Id,sugati__Where_to_go__c> pp=new Map<Id,sugati__Where_to_go__c>([SELECT Id,Name FROM sugati__Where_to_go__c WHERE Id IN :places]);
  Map<Id,sugati__Airport__c> ap=new Map<Id,sugati__Airport__c>([SELECT Id,Name FROM sugati__Airport__c WHERE Id IN :airports]);
  Map<Id,Opportunity> oo=new Map<Id,Opportunity>([SELECT Id,StageName,sugati__O_Is_Template__c,sugati__O_FIT_Template__c FROM Opportunity WHERE Id IN :trips]);
  Map<Id,List<sugati__Supplier_Booking__c>> staysByTrip=stays(selected,types);
  for(sugati__Supplier_Booking__c r:selected){
   String type=types.get(r.RecordTypeId).getDeveloperName();sugati__Activity__c a=aa.get(r.sugati__SB_What_to_do__c);
   String sourceName=a==null?'':a.Name,summary=a==null?'':a.IWB_At_A_Glance_Summary__c;
   if(String.isBlank(summary))summary=excerpt(r.sugati__SB_Itinerary_Description__c);
   if(String.isBlank(summary)&&a!=null)summary=excerpt(a.sugati__WH_Description__c);
   String hotel=ss.containsKey(r.sugati__SB_Supplier__c)?ss.get(r.sugati__SB_Supplier__c).Name:r.sugati__SB_Itinerary_Title__c;
   sugati__Supplier_Booking__c old=oldRows==null?null:(sugati__Supplier_Booking__c)oldRows.get(r.Id);
   // Preserve an intentionally edited custom outline; native Compose recipes remain managed.
   if(old!=null && old.IWB_At_A_Glance_Managed__c==true && cleanRoom(r.sugati__SB_Itinerary_At_A_Glance__c)!=cleanRoom(old.sugati__SB_Itinerary_At_A_Glance__c)){
    String incoming=plain(cleanRoom(r.sugati__SB_Itinerary_At_A_Glance__c));
    Boolean nativeRecipe=String.isBlank(incoming)||incoming==sourceName||incoming==plain(sourceName+' '+summary)||incoming==plain(hotel)||incoming.contains('Check In:')||incoming.contains('Check-in Ref:');
    if(!nativeRecipe){r.IWB_At_A_Glance_Managed__c=false;continue;}
   }
   String city=pp.containsKey(r.sugati__SB_Where_to_go__c)?pp.get(r.sugati__SB_Where_to_go__c).Name:'';
   String routeFrom=ss.containsKey(r.sugati__S_SB_From_Supplier__c)?ss.get(r.sugati__S_SB_From_Supplier__c).Name:(ap.containsKey(r.sugati__SB_Departure_Airport_l__c)?ap.get(r.sugati__SB_Departure_Airport_l__c).Name:city);
   String routeTo=ss.containsKey(r.sugati__S_SB_To_Supplier__c)?ss.get(r.sugati__S_SB_To_Supplier__c).Name:(ap.containsKey(r.sugati__SB_Arrival_Airport_l__c)?ap.get(r.sugati__SB_Arrival_Airport_l__c).Name:(pp.containsKey(r.sugati__S_SB_To_Where_to_go__c)?pp.get(r.sugati__S_SB_To_Where_to_go__c).Name:''));
   Opportunity o=oo.get(r.sugati__SB_Opportunity__c);
   Boolean released=oldRows!=null&&o!=null&&!o.sugati__O_Is_Template__c&&!o.sugati__O_FIT_Template__c&&new Set<String>{'Contract Signed','Booked'}.contains(o.StageName)&&new Set<String>{'Booked','Reconfirmed'}.contains(r.sugati__SB_Booking_Status__c)&&r.Final_Details_Managed__c==true&&r.Publish_Final_Details__c==true;
   String text='';
   if(type=='Accommodation'){
    text=p(hotel);String stay=day(r.sugati__SB_From_Date__c)+(r.sugati__SB_To_Date__c==null?'':' – '+day(r.sugati__SB_To_Date__c));
    if(r.sugati__SB_From_Date__c!=null&&r.sugati__SB_To_Date__c!=null){Integer nights=r.sugati__SB_From_Date__c.daysBetween(r.sugati__SB_To_Date__c);if(nights>0)stay+=' · '+nights+' '+(nights==1?'night':'nights');}
    text+=line('Stay',stay)+line('Room type',r.sugati__SB_Room_Type__c);
    if(r.sugati__SB_No_of_Rooms__c!=null&&r.sugati__SB_No_of_Rooms__c>1)text+=line('Rooms',String.valueOf(r.sugati__SB_No_of_Rooms__c.intValue()));
    if(released){text+=line('Check-in from',clock(r.sugati__SB_Check_In_Time__c))+line('Check-out by',clock(r.sugati__SB_Departure_Time__c))+line('Confirmation',r.sugati__SB_Booking_Ref__c);}
   }else if(new Set<String>{'Excursion','Tour','City_Info','City_Guide'}.contains(type)){
    text=p(join(String.isBlank(r.sugati__SB_Itinerary_Title__c)?sourceName:r.sugati__SB_Itinerary_Title__c,summary,' — '));
    // Before release, the meeting point and guide the builder put in the client text (the Build tab's
    // "Insert into client text") also show at a glance. After release the booked details below replace them.
    // Once the booker saves the confirmed details the app takes those sentences out of the client text
    // (Dec 15 2026), so the line's own meeting point and guide fields stand in.
    if(!released&&new Set<String>{'Excursion','Tour'}.contains(type)){
     String meet=fromClientText(r.sugati__SB_Itinerary_Description__c,'Meeting point'),guideText=fromClientText(r.sugati__SB_Itinerary_Description__c,'Guide');
     if(String.isBlank(meet))meet=r.sugati__SB_Pickup_Point__c;
     if(String.isBlank(guideText))guideText=r.IWB_Guide_Name__c;
     if(String.isBlank(guideText))guideText=r.sugati__SB_Name_Of_Driver__c;
     // Derek (Dec 17 2026): excursions show title, guide, contact and meeting point at a glance.
     text+=line('Meeting point',meet)+wrap(join(pair('Guide',guideText),pair('Contact',r.sugati__SB_Phone_No__c),' · '));
    }
    if(released&&new Set<String>{'Excursion','Tour'}.contains(type)){
     String guide=pair('Guide',r.sugati__SB_Name_Of_Driver__c),phone=pair('Contact',r.sugati__SB_Phone_No__c);
     text+=wrap(join(guide,phone,' · '))+line('Meeting point',r.sugati__SB_Pickup_Point__c);
     String scheduleStart=clock(r.sugati__SB_From_Time__c),scheduleEnd=clock(r.sugati__SB_To_Time__c);if(String.isBlank(scheduleStart)&&r.sugati__S_SB_From_Time__c!=null)scheduleStart=clock(String.valueOf(r.sugati__S_SB_From_Time__c));if(String.isBlank(scheduleEnd)&&r.sugati__S_SB_To_Time__c!=null)scheduleEnd=clock(String.valueOf(r.sugati__S_SB_To_Time__c));
     text+=line('Time',join(scheduleStart,scheduleEnd,' – '))+line('Confirmation',r.sugati__SB_Booking_Ref__c);
    }
   }else if(type=='Lunch_your_choice')text=p('Lunch at your own pace'+area(city)+'. Browse Recommendations'+arrow(city)+' → Lunch.');
   else if(type=='Dinner_your_choice')text=p('Choose a walk-in dinner'+area(city)+', or reserve directly at another restaurant listed under Recommendations'+arrow(city)+'.');
   else if(type=='Breakfast_your_choice')text=p('Breakfast at your own pace'+area(city)+'. Browse Recommendations for local cafés and breakfast ideas.');
   else if(type=='Aperitivo_Time')text=p('Pause for an Italian aperitivo. Find suggested bars under Recommendations'+arrow(city)+' → Aperitivo.');
   else if(type=='Dinner_Reservation'||type=='Lunch_Reservation')text=p((released?'':'Proposed ')+(type=='Dinner_Reservation'?'dinner':'lunch')+' reservation'+(String.isBlank(sourceName)?'':' at '+sourceName)+'.');
   else if(type=='Free_Time'||type=='Days_at_Leisure'||type=='Own_Arrangement')text=p(String.isBlank(summary)?'Enjoy time at your own pace'+area(city)+'. Browse Recommendations for local ideas.':summary);
   else if(type=='Check_Out'){
    // The hotel of the stay that ends that day (the line's own title is "Check Out Day").
    String leaving=hotelLeft(r,staysByTrip.get(r.sugati__SB_Opportunity__c));
    text=p(String.isBlank(leaving)?'Check out of your hotel'+area(city)+'.':'Check out of '+leaving+'.');
   }
   else {
    // Transfers, trains, flights: "<type>: <from> → <to>" from the line's own From/To (supplier, station or
    // airport; To may be a city) and its departure time. Without a From/To, the line's title says it best
    // ("Taxi: hotel → Roma Termini"); the trip's city alone ("Transfer: Rome.") says nothing.
    String fromPlace=ss.containsKey(r.sugati__S_SB_From_Supplier__c)?ss.get(r.sugati__S_SB_From_Supplier__c).Name:(ap.containsKey(r.sugati__SB_Departure_Airport_l__c)?ap.get(r.sugati__SB_Departure_Airport_l__c).Name:'');
    String mode=type=='Rail'?'Train':type=='Ferry'?'Ferry':type=='Int_Flight'?'International flight':type=='Dom_Flights'?'Connecting flight':type=='Car_Hire'?'Rental car':type.contains('Speed_Boat')?'Water transfer':type=='Transfer'?'Transfer':type.contains('Private')?'Private transfer':'Transfer';
    String core;
    if(!String.isBlank(fromPlace)&&!String.isBlank(routeTo))core=mode+': '+fromPlace+' → '+routeTo;
    else if(!String.isBlank(routeTo))core=mode+' to '+routeTo;
    else if(!String.isBlank(fromPlace))core=mode+' from '+fromPlace;
    // A title that only repeats the type (IWB_Row_Text_Defaults names a bare rail line "Train") adds nothing.
    else if(!String.isBlank(r.sugati__SB_Itinerary_Title__c)&&!r.sugati__SB_Itinerary_Title__c.trim().equalsIgnoreCase(mode)&&r.sugati__SB_Itinerary_Title__c.trim()!=types.get(r.RecordTypeId).getName()){String title=r.sugati__SB_Itinerary_Title__c.trim();core=title.contains(':')||title.contains('→')?title:mode+': '+title;}
    else core=mode;
    String departs=clock(r.sugati__SB_From_Time__c);if(String.isBlank(departs)&&r.sugati__S_SB_From_Time__c!=null)departs=clock(String.valueOf(r.sugati__S_SB_From_Time__c));
    text=p(core.removeEnd('.')+(String.isBlank(departs)?'':' · departs '+departs)+'.');
   }
   r.sugati__SB_Itinerary_At_A_Glance__c=text;
  }
 }
 /** Accommodation lines (included options only) of the trips that have a Check Out line being written. */
 private static Map<Id,List<sugati__Supplier_Booking__c>> stays(List<sugati__Supplier_Booking__c> rows,Map<Id,Schema.RecordTypeInfo> types){
  Set<Id> trips=new Set<Id>();
  for(sugati__Supplier_Booking__c r:rows)if(types.get(r.RecordTypeId).getDeveloperName()=='Check_Out'&&r.sugati__SB_Opportunity__c!=null)trips.add(r.sugati__SB_Opportunity__c);
  Map<Id,List<sugati__Supplier_Booking__c>> result=new Map<Id,List<sugati__Supplier_Booking__c>>();
  if(trips.isEmpty())return result;
  Set<Id> seenChoice=new Set<Id>();
  for(sugati__Supplier_Booking__c s:[SELECT Id,sugati__SB_Opportunity__c,sugati__SB_To_Date__c,sugati__SB_Day__c,sugati__SB_Night__c,sugati__SB_Itinerary_Title__c,sugati__SB_Supplier__r.Name,sugati__S_SB_Supplier_Booking_Choice__c FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c IN :trips AND RecordType.DeveloperName='Accommodation' ORDER BY Id]){
   // The included option of a choice group is its oldest line (ORDER BY Id).
   if(s.sugati__S_SB_Supplier_Booking_Choice__c!=null&&!seenChoice.add(s.sugati__S_SB_Supplier_Booking_Choice__c))continue;
   if(!result.containsKey(s.sugati__SB_Opportunity__c))result.put(s.sugati__SB_Opportunity__c,new List<sugati__Supplier_Booking__c>());
   result.get(s.sugati__SB_Opportunity__c).add(s);
  }
  return result;
 }
 /** The hotel whose stay ends on the check-out line's date (or day), by supplier name, else its title without "(n nights)". */
 @TestVisible private static String hotelLeft(sugati__Supplier_Booking__c checkOut,List<sugati__Supplier_Booking__c> tripStays){
  if(tripStays==null)return '';
  for(sugati__Supplier_Booking__c s:tripStays){
   Boolean byDate=checkOut.sugati__SB_From_Date__c!=null&&s.sugati__SB_To_Date__c==checkOut.sugati__SB_From_Date__c;
   Boolean byDay=checkOut.sugati__SB_Day__c!=null&&s.sugati__SB_Day__c!=null&&s.sugati__SB_Night__c!=null&&s.sugati__SB_Day__c+s.sugati__SB_Night__c==checkOut.sugati__SB_Day__c;
   if(!byDate&&!byDay)continue;
   String name=s.sugati__SB_Supplier__r==null?'':s.sugati__SB_Supplier__r.Name;
   if(String.isBlank(name)&&!String.isBlank(s.sugati__SB_Itinerary_Title__c))name=s.sugati__SB_Itinerary_Title__c.replaceAll('\\s*\\(\\d+\\s+nights?\\)\\s*$','');
   if(!String.isBlank(name)&&!name.containsIgnoreCase('TBD'))return name.trim();
  }
  return '';
 }
 /** "Meeting point: your hotel. Guide: Federica (WhatsApp +39 …)." in the client text → the value after the label. */
 @TestVisible private static String fromClientText(String html,String label){
  if(String.isBlank(html))return '';
  String text=plain(html.replaceAll('(?i)</(?:p|li|div)>|<br\\s*/?>','. '));
  Matcher m=Pattern.compile('(?i)\\b'+label+':\\s*(.+?)(?=\\.?\\s+(?:Meeting point|Guide|Contact|Suggested tip):|\\.\\s|\\.?$)').matcher(text);
  return m.find()?m.group(1).trim().removeEnd('.'):'';
 }
 private static String cleanRoom(String s){return s==null?'':s.replaceAll('(?is)<p>\\s*<(?:b|strong)>\\s*Room type:\\s*</(?:b|strong)>[^<]*</p>','');}
 private static String plain(String s){return String.isBlank(s)?'':s.stripHtmlTags().unescapeHtml4().replace('&nbsp;',' ').replaceAll('\\s+',' ').trim();}
 @TestVisible private static String excerpt(String value){
  if(String.isBlank(value))return '';
  String text=plain(value.replaceAll('(?i)</(?:p|li|div)>',' '));String chosen='';
  for(String sentence:text.split('(?<=[.!?])\\s+(?=[A-Z])')){
   if(!Pattern.compile('(?i)(\\b(phone|whatsapp|confirmation|booking ref|meeting point|pick.?up|tipping|gratuity|contact number|your details)\\b|https?://|[\\w.+-]+@[\\w.-]+\\.[a-z]{2,}|\\+\\d[\\d ()-]{7,})').matcher(sentence).find()){chosen=sentence;break;}
  }
  if(chosen.length()>260)chosen=chosen.substring(0,257).substringBeforeLast(' ')+'…';
  List<String> words=chosen.split(' ');if(words.size()>32){List<String> head=new List<String>();for(Integer i=0;i<30;i++)head.add(words[i]);chosen=String.join(head,' ')+'…';}
  return chosen;
 }
 private static String area(String city){return String.isBlank(city)?'':' in '+city;}
 private static String arrow(String city){return String.isBlank(city)?'':' → '+city;}
 private static String join(String a,String b,String separator){return String.isBlank(a)?(String.isBlank(b)?'':b):(String.isBlank(b)?a:a+separator+b);}
 private static String p(String s){return String.isBlank(s)?'':'<p>'+s.escapeHtml4()+'</p>';}
 private static String wrap(String s){return String.isBlank(s)?'':'<p>'+s+'</p>';}
 private static String pair(String label,String value){return String.isBlank(value)?'':'<strong>'+label+':</strong> '+value.escapeHtml4();}
 private static String line(String label,String value){return wrap(pair(label,value));}
 private static String day(Date value){return value==null?'':MONTHS[value.month()-1]+' '+value.day()+', '+value.year();}
 @TestVisible private static String clock(String value){
  if(String.isBlank(value))return '';
  Matcher m=Pattern.compile('(?i)^(\\d{1,2})(?::(\\d{2}))?(?::\\d{2}(?:\\.\\d{3})?Z?)?\\s*(AM|PM)?$').matcher(value.trim());
  if(!m.matches())return value.trim();Integer hour=Integer.valueOf(m.group(1));String minute=m.group(2)==null?'00':m.group(2),suffix=m.group(3);
  if(hour>23||Integer.valueOf(minute)>59)return '';
  if(suffix!=null)return String.valueOf(hour==0? 12 : hour)+':'+minute+' '+suffix.toUpperCase();
  return String.valueOf(Math.mod(hour,12)==0? 12 : Math.mod(hour,12))+':'+minute+' '+(hour>=12?'PM':'AM');
 }
}