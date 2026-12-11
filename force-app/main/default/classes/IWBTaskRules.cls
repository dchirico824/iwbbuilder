/**
 * Subtasks (Peter, Dec 11 2026; docs/spec-tasks.md). A Task's IWB_Parent_Task_Id__c holds its
 * parent Task's Id (Text: a custom lookup on Activity cannot point to Task).
 *
 *  - A parent cannot be completed (or otherwise closed) while any of its subtasks is open.
 *  - One level deep: a subtask's parent must be a Task that has no parent itself.
 *
 * Messages are "English. / Italiano." like the booking rules; the team app shows its half.
 */
public without sharing class IWBTaskRules {
    public static final String OPEN_SUBTASKS =
        'Complete its subtasks first. / Completa prima le sue sottoattività.';
    public static final String TOO_DEEP =
        'A subtask cannot have its own subtasks. / Una sottoattività non può avere sottoattività.';
    public static final String NO_PARENT =
        'That parent task does not exist. / L\'attività principale non esiste.';

    /** Task before insert / before update. */
    public static void check(List<Task> newList, Map<Id, Task> oldMap) {
        Set<String> closed = new Set<String>();
        for (TaskStatus s : [SELECT ApiName FROM TaskStatus WHERE IsClosed = true]) closed.add(s.ApiName);

        // Closing a parent with open subtasks.
        Set<Id> closing = new Set<Id>();
        for (Task t : newList) {
            Task before = oldMap == null ? null : oldMap.get(t.Id);
            if (before != null && closed.contains(t.Status) && !closed.contains(before.Status)) closing.add(t.Id);
        }
        if (!closing.isEmpty()) {
            Set<String> keys = new Set<String>();
            for (Id id : closing) keys.add(String.valueOf(id));
            Set<String> withOpen = new Set<String>();
            for (Task child : [SELECT IWB_Parent_Task_Id__c FROM Task WHERE IWB_Parent_Task_Id__c IN :keys AND IsClosed = false]) {
                withOpen.add(child.IWB_Parent_Task_Id__c);
            }
            for (Task t : newList) {
                if (closing.contains(t.Id) && withOpen.contains(String.valueOf(t.Id))) t.addError(OPEN_SUBTASKS);
            }
        }

        // One level deep, and the parent must exist.
        Map<Id, List<Task>> byParent = new Map<Id, List<Task>>();
        for (Task t : newList) {
            if (String.isBlank(t.IWB_Parent_Task_Id__c)) continue;
            Task before = oldMap == null ? null : oldMap.get(t.Id);
            if (before != null && before.IWB_Parent_Task_Id__c == t.IWB_Parent_Task_Id__c) continue;
            Id parentId;
            try {
                parentId = Id.valueOf(t.IWB_Parent_Task_Id__c);
            } catch (Exception e) {
                t.addError(NO_PARENT);
                continue;
            }
            t.IWB_Parent_Task_Id__c = String.valueOf(parentId); // always the 18-character Id
            if (!byParent.containsKey(parentId)) byParent.put(parentId, new List<Task>());
            byParent.get(parentId).add(t);
        }
        if (byParent.isEmpty()) return;
        Map<Id, Task> parents = new Map<Id, Task>([SELECT Id, IWB_Parent_Task_Id__c FROM Task WHERE Id IN :byParent.keySet()]);
        Set<String> parentsOfOthers = new Set<String>();
        if (oldMap != null) {
            Set<String> keys = new Set<String>();
            for (Task t : newList) keys.add(String.valueOf(t.Id));
            for (Task child : [SELECT IWB_Parent_Task_Id__c FROM Task WHERE IWB_Parent_Task_Id__c IN :keys]) parentsOfOthers.add(child.IWB_Parent_Task_Id__c);
        }
        for (Id parentId : byParent.keySet()) {
            Task parent = parents.get(parentId);
            for (Task t : byParent.get(parentId)) {
                if (parent == null) t.addError(NO_PARENT);
                else if (String.isNotBlank(parent.IWB_Parent_Task_Id__c) || parentId == t.Id || parentsOfOthers.contains(String.valueOf(t.Id))) t.addError(TOO_DEEP);
            }
        }
    }
}
