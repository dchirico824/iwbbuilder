/**
 * Every step's date for one booking, for the booking drawer's path (Peter, Dec 11 2026: "the due
 * dates should be seen"):
 *
 *  - steps already reached: the day the booking moved into them (Booking_Stage__c field history);
 *  - the current step: its due date, and the date the rule gives (so the app can mark a date the
 *    booker changed by hand);
 *  - later steps: the due date the rule would give if the booking moved there today.
 *
 * The rule dates come from the real flow (IWB - Booking Stage Due Date), not a copy of its
 * formulas: each move is made inside a savepoint and rolled back, so nothing is saved. Moves go
 * through On Hold first (a pause keeps the date), so the "leaving Book" completion checks don't
 * refuse them; a hotel with no reservation ref gets a placeholder ref inside the savepoint only,
 * for the same reason. A step whose rule gives no date of its own shows none.
 */
public with sharing class IWBDueDates {
    public static final List<String> MAIN = new List<String>{
        'Research', 'Book', 'Pay Deposit', 'Complete Payment', 'Confirm', 'Final Details', 'Booking Complete'
    };

    public class Request {
        @InvocableVariable(required=true label='Supplier Booking Id')
        public Id bookingId;
    }

    public class Result {
        @InvocableVariable(label='Dates as JSON')
        public String json;
    }

    public class StepDate {
        public String stage;
        /** reached | due | expected */
        public String kind;
        public Date dateValue;
    }

    public class Dates {
        public String stage;
        public Date due;
        /** The rule's date for the current step (null if the rule gives none). */
        public Date ruleDue;
        public List<StepDate> steps = new List<StepDate>();
    }

    @InvocableMethod(label='IWB booking step dates' description='Reached, due and expected dates for each step of one Supplier Booking')
    public static List<Result> forBookings(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request request : requests) {
            Result result = new Result();
            result.json = JSON.serialize(compute(request.bookingId));
            results.add(result);
        }
        return results;
    }

    public static Dates compute(Id bookingId) {
        sugati__Supplier_Booking__c line = [
            SELECT Id, Booking_Stage__c, Booking_Action_By__c, sugati__SB_Reservation_Ref__c
            FROM sugati__Supplier_Booking__c WHERE Id = :bookingId
        ];
        Dates out = new Dates();
        out.stage = line.Booking_Stage__c;
        out.due = line.Booking_Action_By__c;

        // Reached: the latest day the booking moved into each main step.
        Map<String, Date> reached = new Map<String, Date>();
        for (sugati__Supplier_Booking__History h : [
            SELECT NewValue, CreatedDate FROM sugati__Supplier_Booking__History
            WHERE ParentId = :bookingId AND Field = 'Booking_Stage__c' ORDER BY CreatedDate ASC
        ]) {
            if (h.NewValue instanceof String) reached.put((String) h.NewValue, h.CreatedDate.date());
        }

        Integer at = MAIN.indexOf(line.Booking_Stage__c);
        // A paused line: its place is the main step it paused from (the last one reached).
        Boolean paused = at < 0;
        if (paused) {
            for (Integer i = MAIN.size() - 1; i >= 0; i--) {
                if (reached.containsKey(MAIN[i])) { at = i; break; }
            }
        }

        // The rule's dates: the current step (unless paused) and every later step, in one
        // walk inside one savepoint (each save runs the booking automation, ~14 queries).
        // Later steps first, then back to the current one: no move leaves Book (whose completion
        // checks could refuse it), and the walk ends where the booking started.
        List<String> walk = new List<String>();
        for (Integer i = Math.max(at + 1, 1); i < MAIN.size(); i++) {
            if (MAIN[i] != 'Booking Complete') walk.add(MAIN[i]);
        }
        if (!paused && at >= 0) walk.add(MAIN[at]);
        Map<String, Date> rule = ruleDates(line, walk);
        if (!paused && at >= 0) out.ruleDue = rule.get(MAIN[at]);

        for (Integer i = 0; i < MAIN.size(); i++) {
            String stage = MAIN[i];
            if (stage == 'Booking Complete') continue;
            StepDate step = new StepDate();
            step.stage = stage;
            if (i < at || (paused && i == at)) {
                step.kind = 'reached';
                step.dateValue = reached.get(stage);
            } else if (i == at) {
                step.kind = 'due';
                step.dateValue = line.Booking_Action_By__c;
            } else if (stage == 'Research') {
                continue;
            } else {
                step.kind = 'expected';
                step.dateValue = rule.get(stage);
            }
            out.steps.add(step);
        }
        return out;
    }

    @TestVisible static String lastError;

    /**
     * The flow's date for each stage in `stages`, walking the booking through them inside one
     * savepoint and rolling back. The first move goes through On Hold (a pause keeps the date),
     * so the "leaving Book" checks don't refuse it, and the caller orders the walk so no later move
     * leaves Book either; each move clears the due date first, so a
     * stage whose rule gives no date of its own comes back empty. Stops at the first refusal.
     */
    @TestVisible static Map<String, Date> ruleDates(sugati__Supplier_Booking__c line, List<String> stages) {
        Map<String, Date> dates = new Map<String, Date>();
        if (stages.isEmpty()) return dates;
        Savepoint sp = Database.setSavepoint();
        try {
            update new sugati__Supplier_Booking__c(Id = line.Id, Booking_Stage__c = 'On Hold');
            for (String stage : stages) {
                sugati__Supplier_Booking__c move = new sugati__Supplier_Booking__c(Id = line.Id, Booking_Stage__c = stage, Booking_Action_By__c = null);
                if (String.isBlank(line.sugati__SB_Reservation_Ref__c)) move.sugati__SB_Reservation_Ref__c = 'preview';
                update move;
                dates.put(stage, [SELECT Booking_Action_By__c FROM sugati__Supplier_Booking__c WHERE Id = :line.Id].Booking_Action_By__c);
            }
        } catch (Exception e) {
            lastError = e.getMessage();
        } finally {
            Database.rollback(sp);
        }
        return dates;
    }
}
