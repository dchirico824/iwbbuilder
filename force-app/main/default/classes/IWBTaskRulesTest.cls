@IsTest
private class IWBTaskRulesTest {
    static Task make(String subject, Id parentId) {
        Task t = new Task(Subject = subject, Status = 'Not Started', OwnerId = UserInfo.getUserId(), IWB_Parent_Task_Id__c = parentId == null ? null : String.valueOf(parentId).left(15));
        insert t;
        return t;
    }

    static String tryUpdate(Task t) {
        try {
            update t;
            return null;
        } catch (DmlException e) {
            return e.getMessage();
        }
    }

    @IsTest
    static void parentWaitsForItsSubtasks() {
        Task parent = make('Parent', null);
        Task child = make('Child', parent.Id);
        Assert.areEqual(String.valueOf(parent.Id), [SELECT IWB_Parent_Task_Id__c FROM Task WHERE Id = :child.Id].IWB_Parent_Task_Id__c, 'stored as 18 characters');
        String blocked = tryUpdate(new Task(Id = parent.Id, Status = 'Completed'));
        Assert.isTrue(blocked != null && blocked.contains('subtasks first'), 'open subtask: blocked, got ' + blocked);
        Assert.isNull(tryUpdate(new Task(Id = child.Id, Status = 'Completed')), 'the subtask completes');
        Assert.isNull(tryUpdate(new Task(Id = parent.Id, Status = 'Completed')), 'then the parent completes');
        Assert.isNull(tryUpdate(new Task(Id = parent.Id, Status = 'Not Started')), 'and can be reopened');
    }

    @IsTest
    static void oneLevelDeep() {
        Task parent = make('Parent', null);
        Task child = make('Child', parent.Id);
        String deeper;
        try {
            make('Grandchild', child.Id);
        } catch (DmlException e) {
            deeper = e.getMessage();
        }
        Assert.isTrue(deeper != null && deeper.contains('cannot have its own subtasks'), 'grandchild refused, got ' + deeper);
        String parentUnder = tryUpdate(new Task(Id = parent.Id, IWB_Parent_Task_Id__c = make('Other', null).Id));
        Assert.isTrue(parentUnder != null && parentUnder.contains('cannot have its own subtasks'), 'a parent cannot become a subtask, got ' + parentUnder);
    }

    @IsTest
    static void parentMustExist() {
        String error;
        try {
            insert new Task(Subject = 'Orphan', Status = 'Not Started', IWB_Parent_Task_Id__c = 'not-an-id');
        } catch (DmlException e) {
            error = e.getMessage();
        }
        Assert.isTrue(error != null && error.contains('does not exist'), 'bad id refused, got ' + error);
    }
}
