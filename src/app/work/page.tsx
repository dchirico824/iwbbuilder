import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { getCurrentUser } from "@/lib/current-user";
import { GROUP_ORDER, groupWork, loadMyWork, todayIn, type WorkGroup, type WorkItem } from "@/lib/work";
import { t, type Locale, type MessageKey } from "@/i18n/messages";

const GROUP_KEY: Record<WorkGroup, MessageKey> = {
  overdue: "work.group.overdue",
  today: "work.group.today",
  week: "work.group.week",
  later: "work.group.later",
  noDate: "work.group.noDate",
};

export default async function MyWork() {
  const user = await getCurrentUser();
  const items = await loadMyWork(user.sf, user.sfUserId);
  const groups = groupWork(items, todayIn());
  const L = user.locale;

  return (
    <AppShell locale={L} name={user.name} roleLabel={user.roleConfig.label[L]}>
      <h1 className="text-2xl">{t(L, "work.title")}</h1>
      {items.length === 0 && <p className="mt-6">{t(L, "work.empty")}</p>}
      {GROUP_ORDER.filter((g) => groups[g].length > 0).map((g) => (
        <section key={g} className="mt-8">
          <h2 className={`text-sm font-semibold uppercase tracking-wider ${g === "overdue" ? "text-alert" : ""}`}>
            {t(L, GROUP_KEY[g])} <span className="text-charcoal/60">({groups[g].length})</span>
          </h2>
          <ul className="mt-3 divide-y divide-sand rounded-xl bg-white shadow-sm">
            {groups[g].map((it) => (
              <Row key={`${it.kind}-${it.id}`} item={it} locale={L} />
            ))}
          </ul>
        </section>
      ))}
    </AppShell>
  );
}

const KIND_KEY: Record<WorkItem["kind"], MessageKey> = {
  booking: "work.kind.booking",
  checklist: "work.kind.checklist",
  task: "work.kind.task",
};

function Row({ item, locale }: { item: WorkItem; locale: Locale }) {
  const href = item.kind === "booking" ? `/booking/${item.id}` : item.kind === "checklist" ? `/checklist/${item.id}` : null;
  const body = (
    <div className="flex items-center gap-4 px-4 py-3">
      <span className="w-24 shrink-0 text-xs uppercase tracking-wide text-green/70">{t(locale, KIND_KEY[item.kind])}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-green">{item.title}</p>
        {item.tripName && <p className="truncate text-xs text-charcoal/70">{item.tripName}</p>}
      </div>
      {item.stage && (
        <span
          className={`rounded-full px-3 py-1 text-xs ${item.blocked ? "bg-red-50 text-alert" : "bg-sand text-green"}`}
        >
          {item.stage}
        </span>
      )}
      <span className="w-24 shrink-0 text-right text-sm tabular-nums">{item.due ?? "—"}</span>
    </div>
  );
  return <li>{href ? <Link href={href} className="block hover:bg-sand/40">{body}</Link> : body}</li>;
}
