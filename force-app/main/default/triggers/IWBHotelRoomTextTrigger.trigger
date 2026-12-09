trigger IWBHotelRoomTextTrigger on sugati__Supplier_Booking__c (before insert,before update) {
 IWBHotelRoomText.apply(Trigger.new);
}