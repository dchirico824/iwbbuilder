import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AppShell } from "@/components/AppShell";
import { getCurrentUser } from "@/lib/current-user";
import { soqlString } from "@/lib/salesforce/client";
import { t } from "@/i18n/messages";

interface ChecklistDetail {
  Id: string;
  sugati__CLI_Question_Name__c: string | null;
  sugati__CLI_Calculated_Due_Date__c: string | null;
  sugati__CLI_Question_Stage__c: string | null;
  sugati__CLI_Complete__c: boolean;
  sugati__CLI_Opportunity__r: { Name: string } | null;
}

export default async function ChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  const [c] = await user.sf.query<ChecklistDetail>(
    `SELECT Id, sugati__CLI_Question_Name__c, sugati__CLI_Calculated_Due_Date__c, sugati__CLI_Question_Stage__c,
            sugati__CLI_Complete__c, sugati__CLI_Opportunity__r.Name
       FROM sugati__Checklist_Item__c WHERE Id = ${soqlString(id)}`,
  );
  if (!c) notFound();
  const L = user.locale;

  async function markDone() {
    "use server";
    const u = await getCurrentUser();
    await u.sf.update("sugati__Checklist_Item__c", id, { sugati__CLI_Complete__c: true });
    revalidatePath("/work");
    redirect("/work");
  }

  return (
    <AppShell locale={L} name={user.name} roleLabel={user.roleConfig.label[L]}>
      <p className="text-xs uppercase tracking-wider text-green/70">{t(L, "work.kind.checklist")}</p>
      <h1 className="mt-1 text-2xl">{c.sugati__CLI_Question_Name__c}</h1>
      <p className="mt-1 text-sm">{c.sugati__CLI_Opportunity__r?.Name}</p>
      <p className="mt-4 text-sm">
        {t(L, "work.due")}: <strong>{c.sugati__CLI_Calculated_Due_Date__c ?? "—"}</strong>
      </p>
      {!c.sugati__CLI_Complete__c && user.roleConfig.can.editChecklist && (
        <form action={markDone} className="mt-6">
          <button className="btn" type="submit">
            {t(L, "checklist.markDone")}
          </button>
        </form>
      )}
    </AppShell>
  );
}
