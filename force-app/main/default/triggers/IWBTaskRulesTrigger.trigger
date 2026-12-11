/** Subtask rules on Task (IWBTaskRules). */
trigger IWBTaskRulesTrigger on Task (before insert, before update) {
    IWBTaskRules.check(Trigger.new, Trigger.oldMap);
}
