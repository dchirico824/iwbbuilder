/**
 * Booking work at Contract Signed (Peter, Dec 10 2026; docs/spec-tasks.md "Booking work at signing").
 *
 * When a trip reaches Contract Signed, the whole trip goes to ONE Italian team booker and every
 * bookable line moves to Book in the same save, so the booker is in place when
 * IWB - Booking Stage Due Date sets the Book by date (from IWB_Book_By_Rule__mdt).
 *
 * Booker: capacity round robin over IWB_Booker__mdt. The active booker with the most room left
 * (Capacity minus their open bookings) gets the trip; a tie goes to whoever holds fewer bookings
 * overall, then by name. Nobody active, or no such user: IWB_Setting Lane_Fallback_Booker.
 * A trip that already has a booker keeps them (lines added later go to the same person).
 *
 * Per line:
 *   bookable type, real supplier, stage Research or blank  -> Book + the trip's booker
 *   supplier blank or a "... TBD" placeholder               -> stays in Research
 *   Own Arrangement (record type or checkbox)               -> Final Details, no booker
 *   anything else (not bookable, already past Research, Cancelled) -> untouched
 * Lines are saved one by one (partial success): a line that fails stays as it was and the trip
 * owner gets a Task listing it, so the trip's own save always succeeds.
 */
public without sharing class IWBBookingWork {
    /** The record types IWB books, the same list as IWB_New_Booking_Row_Starts_at_Research. */
    public static final Set<String> BOOKABLE = new Set<String>{
        'Accommodation', 'Excursion', 'Tour', 'Transfer', 'Dinner Reservation', 'Lunch Reservation',
        'Private Road Transfer', 'Rail', 'Int Flight', 'Dom Flights', 'Private Speed Boat Transfer',
        'Car Hire', 'Ferry', 'Private Transfer with Excursion'
    };
    public static final String OWN_ARRANGEMENT = 'Own Arrangement';
    /** Stages a trip counts as signed in (lines added then go straight to Book). */
    public static final Set<String> SIGNED_STAGES = new Set<String>{ 'Contract Signed', 'Booked' };
    /** Open bookings, for a booker's load. */
    public static final Set<String> OPEN_STAGES = new Set<String>{
        'Book', 'Pay Deposit', 'Complete Payment', 'Confirm', 'Final Details',
        'Waiting on Client', 'Waiting on Partner', 'On Hold', 'Modify'
    };

    @TestVisible static Boolean running = false;

    // ---------------------------------------------------------------- triggers

    /** Opportunity after update: trips that just reached Contract Signed. */
    public static void handleTrips(List<Opportunity> newList, Map<Id, Opportunity> oldMap) {
        Set<Id> signed = new Set<Id>();
        for (Opportunity trip : newList) {
            Opportunity before = oldMap.get(trip.Id);
            if (before != null && trip.StageName == 'Contract Signed' && before.StageName != 'Contract Signed') signed.add(trip.Id);
        }
        if (!signed.isEmpty()) run(signed, null);
    }

    /** Supplier Booking after insert / after update: lines added (or given a real supplier) after signing. */
    public static void handleLines(List<sugati__Supplier_Booking__c> newList, Map<Id, sugati__Supplier_Booking__c> oldMap) {
        if (running) return;
        Set<Id> lineIds = new Set<Id>();
        for (sugati__Supplier_Booking__c line : newList) {
            if (line.sugati__SB_Opportunity__c == null) continue;
            sugati__Supplier_Booking__c before = oldMap == null ? null : oldMap.get(line.Id);
            Boolean isNew = before == null;
            Boolean supplierChanged = before != null && before.sugati__SB_Supplier__c != line.sugati__SB_Supplier__c;
            Boolean ownChanged = before != null && before.sugati__SB_Own_Arrangement__c != line.sugati__SB_Own_Arrangement__c;
            if (isNew || supplierChanged || ownChanged) lineIds.add(line.Id);
        }
        if (lineIds.isEmpty()) return;
        Set<Id> tripIds = new Set<Id>();
        for (sugati__Supplier_Booking__c line : [
            SELECT sugati__SB_Opportunity__c FROM sugati__Supplier_Booking__c
            WHERE Id IN :lineIds AND sugati__SB_Opportunity__r.StageName IN :SIGNED_STAGES
        ]) {
            tripIds.add(line.sugati__SB_Opportunity__c);
        }
        if (tripIds.isEmpty()) return;
        // In its own transaction: a stage change made inside the line's own save does not get
        // IWB - Booking Stage Due Date's Book date (verified on TEST- trips), a fresh one does.
        if (System.isQueueable() || System.isFuture() || System.isBatch()) {
            run(tripIds, lineIds);
        } else {
            System.enqueueJob(new LinesJob(tripIds, lineIds));
        }
    }

    /** Lines added after signing, moved to Book a moment later in their own transaction. */
    public class LinesJob implements Queueable {
        Set<Id> tripIds;
        Set<Id> lineIds;
        public LinesJob(Set<Id> tripIds, Set<Id> lineIds) {
            this.tripIds = tripIds;
            this.lineIds = lineIds;
        }
        public void execute(QueueableContext context) {
            run(tripIds, lineIds);
        }
    }

    // ---------------------------------------------------------------- the work

    /** For these trips (and, after signing, only these lines): pick the booker, move lines, save. */
    public static Integer run(Set<Id> tripIds, Set<Id> onlyLines) {
        running = true;
        try {
            Map<Id, List<sugati__Supplier_Booking__c>> linesByTrip = new Map<Id, List<sugati__Supplier_Booking__c>>();
            Map<Id, Id> tripBooker = new Map<Id, Id>();
            for (sugati__Supplier_Booking__c line : [
                SELECT Id, Name, sugati__SB_Opportunity__c, RecordType.Name, Booking_Stage__c, Booking_Assignee__c,
                    sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name, sugati__SB_Own_Arrangement__c,
                    sugati__SB_Booking_Status__c, Needs_Research__c
                FROM sugati__Supplier_Booking__c
                WHERE sugati__SB_Opportunity__c IN :tripIds
            ]) {
                if (!linesByTrip.containsKey(line.sugati__SB_Opportunity__c)) linesByTrip.put(line.sugati__SB_Opportunity__c, new List<sugati__Supplier_Booking__c>());
                linesByTrip.get(line.sugati__SB_Opportunity__c).add(line);
                // A trip that already has a booker keeps them.
                if (line.Booking_Assignee__c != null && !tripBooker.containsKey(line.sugati__SB_Opportunity__c)) {
                    tripBooker.put(line.sugati__SB_Opportunity__c, line.Booking_Assignee__c);
                }
            }

            Pool pool = null;
            List<sugati__Supplier_Booking__c> updates = new List<sugati__Supplier_Booking__c>();
            for (Id tripId : linesByTrip.keySet()) {
                List<sugati__Supplier_Booking__c> moves = new List<sugati__Supplier_Booking__c>();
                Integer toBook = 0;
                for (sugati__Supplier_Booking__c line : linesByTrip.get(tripId)) {
                    if (onlyLines != null && !onlyLines.contains(line.Id)) continue;
                    String next = nextStage(line, onlyLines != null);
                    if (next == null) continue;
                    if (next == 'Book') toBook++;
                    moves.add(line);
                }
                if (moves.isEmpty()) continue;
                Id booker = tripBooker.get(tripId);
                if (booker == null && toBook > 0) {
                    if (pool == null) pool = new Pool();
                    booker = pool.take(toBook);
                }
                for (sugati__Supplier_Booking__c line : moves) {
                    String next = nextStage(line, onlyLines != null);
                    sugati__Supplier_Booking__c change = new sugati__Supplier_Booking__c(Id = line.Id, Booking_Stage__c = next);
                    if (next == 'Book') change.Booking_Assignee__c = booker;
                    updates.add(change);
                }
            }
            if (updates.isEmpty()) return 0;
            List<Database.SaveResult> results = Database.update(updates, false);
            reportFailures(updates, results);
            Integer saved = 0;
            for (Database.SaveResult result : results) if (result.isSuccess()) saved++;
            return saved;
        } finally {
            running = false;
        }
    }

    /** Where a line goes at signing, or null to leave it alone. */
    @TestVisible
    static String nextStage(sugati__Supplier_Booking__c line, Boolean afterSigning) {
        String type = line.RecordType == null ? null : line.RecordType.Name;
        String stage = line.Booking_Stage__c;
        if (line.sugati__SB_Booking_Status__c == 'Cancelled') return null;
        if (stage != null && stage != 'Research') return null;
        if (type == OWN_ARRANGEMENT || line.sugati__SB_Own_Arrangement__c == true) return 'Final Details';
        if (!BOOKABLE.contains(type)) return null;
        if (isTbd(line)) return null;
        // Added after signing and flagged by the builder (Modify / research): stays in Research.
        if (afterSigning && line.Needs_Research__c == true) return null;
        return 'Book';
    }

    /** No supplier, or one of the "... TBD" placeholder suppliers. */
    @TestVisible
    static Boolean isTbd(sugati__Supplier_Booking__c line) {
        if (line.sugati__SB_Supplier__c == null) return true;
        String name = line.sugati__SB_Supplier__r == null ? null : line.sugati__SB_Supplier__r.Name;
        return name != null && name.toUpperCase().contains('TBD');
    }

    /** One Task per trip owner listing the lines that could not move. */
    static void reportFailures(List<sugati__Supplier_Booking__c> updates, List<Database.SaveResult> results) {
        Map<Id, List<String>> problems = new Map<Id, List<String>>();
        Set<Id> failedIds = new Set<Id>();
        for (Integer i = 0; i < results.size(); i++) {
            if (!results[i].isSuccess()) failedIds.add(updates[i].Id);
        }
        if (failedIds.isEmpty()) return;
        Map<Id, String> errors = new Map<Id, String>();
        for (Integer i = 0; i < results.size(); i++) {
            if (!results[i].isSuccess()) errors.put(updates[i].Id, results[i].getErrors()[0].getMessage());
        }
        for (sugati__Supplier_Booking__c line : [
            SELECT Id, Name, sugati__SB_Itinerary_Title__c, sugati__SB_Opportunity__c FROM sugati__Supplier_Booking__c WHERE Id IN :failedIds
        ]) {
            if (!problems.containsKey(line.sugati__SB_Opportunity__c)) problems.put(line.sugati__SB_Opportunity__c, new List<String>());
            problems.get(line.sugati__SB_Opportunity__c).add((line.sugati__SB_Itinerary_Title__c != null ? line.sugati__SB_Itinerary_Title__c : line.Name) + ': ' + errors.get(line.Id));
        }
        List<Task> tasks = new List<Task>();
        for (Opportunity trip : [SELECT Id, OwnerId FROM Opportunity WHERE Id IN :problems.keySet()]) {
            tasks.add(new Task(
                WhatId = trip.Id,
                OwnerId = trip.OwnerId,
                Subject = 'Some bookings could not move to Book automatically',
                Description = String.join(problems.get(trip.Id), '\n'),
                ActivityDate = Date.today()
            ));
        }
        try {
            insert tasks;
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'IWBBookingWork: ' + e.getMessage());
        }
    }

    // ---------------------------------------------------------------- the pool

    /** The booking pool and each booker's load, read once per transaction. */
    /** Tests supply the pool here (custom metadata rows can't be inserted in tests). */
    @TestVisible static List<IWB_Booker__mdt> testBookers;

    public class Pool {
        public List<Member> members = new List<Member>();
        public Id fallback;

        public Pool() {
            Map<String, IWB_Booker__mdt> byUsername = new Map<String, IWB_Booker__mdt>();
            for (IWB_Booker__mdt row : testBookers != null ? testBookers : IWB_Booker__mdt.getAll().values()) {
                if (row.Active__c && String.isNotBlank(row.Username__c)) byUsername.put(row.Username__c.toLowerCase(), row);
            }
            String fallbackUsername = null;
            IWB_Setting__mdt setting = IWB_Setting__mdt.getInstance('Lane_Fallback_Booker');
            if (setting != null) fallbackUsername = setting.Value__c;
            Set<String> usernames = new Set<String>(byUsername.keySet());
            if (fallbackUsername != null) usernames.add(fallbackUsername.toLowerCase());
            Map<Id, Member> byUser = new Map<Id, Member>();
            for (User u : [SELECT Id, Name, Username FROM User WHERE IsActive = TRUE AND Username IN :usernames]) {
                String key = u.Username.toLowerCase();
                if (key == (fallbackUsername == null ? null : fallbackUsername.toLowerCase())) fallback = u.Id;
                IWB_Booker__mdt row = byUsername.get(key);
                if (row == null) continue;
                Member m = new Member(u.Id, u.Name, row.Capacity__c == null ? 0 : row.Capacity__c.intValue());
                members.add(m);
                byUser.put(u.Id, m);
            }
            if (byUser.isEmpty()) return;
            for (AggregateResult r : [
                SELECT Booking_Assignee__c a, COUNT(Id) n FROM sugati__Supplier_Booking__c
                WHERE Booking_Assignee__c IN :byUser.keySet() AND Booking_Stage__c IN :OPEN_STAGES
                GROUP BY Booking_Assignee__c
            ]) {
                byUser.get((Id) r.get('a')).open = (Integer) r.get('n');
            }
            for (AggregateResult r : [
                SELECT Booking_Assignee__c a, COUNT(Id) n FROM sugati__Supplier_Booking__c
                WHERE Booking_Assignee__c IN :byUser.keySet()
                GROUP BY Booking_Assignee__c
            ]) {
                byUser.get((Id) r.get('a')).total = (Integer) r.get('n');
            }
        }

        /** The booker for a trip of `lines` bookings: most room left; ties by fewer bookings overall, then name. */
        public Id take(Integer lines) {
            Member best = null;
            for (Member m : members) {
                if (best == null || m.room() > best.room() || (m.room() == best.room() && (m.total < best.total || (m.total == best.total && m.name < best.name)))) {
                    best = m;
                }
            }
            if (best == null) return fallback;
            best.open += lines;
            best.total += lines;
            return best.userId;
        }
    }

    public class Member {
        public Id userId;
        public String name;
        public Integer capacity;
        public Integer open = 0;
        public Integer total = 0;
        public Member(Id userId, String name, Integer capacity) {
            this.userId = userId;
            this.name = name;
            this.capacity = capacity;
        }
        public Integer room() {
            return capacity - open;
        }
    }
}
