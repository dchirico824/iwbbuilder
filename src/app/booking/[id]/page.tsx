import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AppShell } from "@/components/AppShell";
import { getCurrentUser } from "@/lib/current-user";
import { BOOKING_STAGES, loadBooking, type BookingStage } from "@/lib/work";
import { t } from "@/i18n/messages";

/**
 * Booking drawer (phase 2b). The app only writes the stage; due dates, gates and assignment
 * come from Salesforce Flows/validation (CLAUDE.md decision 4). A blocked move surfaces the
 * validation message from Salesforce.
 */
export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { id } = await params;
  const { saved, error } = await searchParams;
  const user = await getCurrentUser();
  const b = await loadBooking(user.sf, id);
  if (!b) notFound();
  const L = user.locale;

  async function moveStage(formData: FormData) {
    "use server";
    const stage = String(formData.get("stage")) as BookingStage;
    if (!BOOKING_STAGES.includes(stage)) return;
    const u = await getCurrentUser();
    try {
      await u.sf.update("sugati__Supplier_Booking__c", id, { Booking_Stage__c: stage });
    } catch (e) {
      const msg = (e as { errors?: { message?: string }[] }).errors?.[0]?.message ?? "error";
      redirect(`/booking/${id}?error=${encodeURIComponent(msg)}`);
    }
    revalidatePath("/work");
    redirect(`/booking/${id}?saved=1`);
  }

  const sfUrl = `${(await user.sf.session()).instanceUrl}/${b.Id}`;

  return (
    <AppShell locale={L} name={user.name} roleLabel={user.roleConfig.label[L]}>
      <p className="text-xs uppercase tracking-wider text-green/70">
        {b.sugati__SB_Component_Name__c} · {b.Name}
      </p>
      <h1 className="mt-1 text-2xl">{b.Task_Title__c ?? b.sugati__SB_Supplier__r?.Name ?? b.Name}</h1>
      <p className="mt-1 text-sm">{b.sugati__SB_Opportunity__r?.Name}</p>

      <dl className="mt-6 grid grid-cols-2 gap-4 rounded-xl bg-white p-5 text-sm shadow-sm sm:grid-cols-4">
        <Field label={t(L, "booking.stage")} value={b.Booking_Stage__c} />
        <Field label={t(L, "work.due")} value={b.Booking_Action_By__c} />
        <Field label={t(L, "booking.supplier")} value={b.sugati__SB_Supplier__r?.Name} />
        <Field
          label={t(L, "booking.dates")}
          value={[b.sugati__SB_From_Date__c, b.sugati__SB_To_Date__c].filter(Boolean).join(" → ")}
        />
      </dl>

      <form action={moveStage} className="mt-6 flex items-end gap-3 rounded-xl bg-white p-5 shadow-sm">
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-green/70">{t(L, "booking.moveTo")}</span>
          <select name="stage" defaultValue={b.Booking_Stage__c ?? "Research"} className="mt-1 rounded-lg border border-sand px-3 py-2">
            {BOOKING_STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" type="submit">
          {t(L, "booking.save")}
        </button>
        {saved && <p className="text-sm text-green">{t(L, "booking.saved")}</p>}
        {error && <p className="text-sm text-alert">{error}</p>}
      </form>

      {b.Booking_Note__c && <Block title={t(L, "booking.note")} text={b.Booking_Note__c} />}
      {b.Supplier_Contact_Details__c && <Block title={t(L, "booking.supplier")} text={b.Supplier_Contact_Details__c} />}
      {b.Task_Log__c && <Block title={t(L, "booking.updates")} text={b.Task_Log__c} />}

      <a href={sfUrl} target="_blank" rel="noreferrer" className="mt-6 inline-block text-sm underline">
        {t(L, "booking.openInSalesforce")}
      </a>
    </AppShell>
  );
}

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-green/70">{label}</dt>
      <dd className="mt-1 font-semibold text-green">{value || "—"}</dd>
    </div>
  );
}

function Block({ title, text }: { title: string; text: string }) {
  return (
    <section className="mt-6 rounded-xl bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wider">{title}</h2>
      <p className="mt-2 whitespace-pre-wrap text-sm">{text.replace(/<[^>]+>/g, "")}</p>
    </section>
  );
}
