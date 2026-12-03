import Link from "next/link";
import type { MyHostPlan } from "@/components/create-confirm";
import { ButtonLink, Card, Pill } from "@/components/ui";
import { fmtDate, plural } from "@/lib/format";

/** The host's paid plan(s) on the host dashboard. Nothing shows for admins and
 *  admin-granted hosts without a paid plan. */
export function HostPlanCard({ p }: { p: MyHostPlan | null }) {
  if (!p || (p.exempt && !p.plans.length)) return null;
  const active = p.plans.filter((x) => x.can_create || p.open_tournament);
  const n = p.next;

  return (
    <Card className="flex flex-wrap items-center gap-x-8 gap-y-4 p-5">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">Your host plan</p>
        {n ? (
          <>
            <p className="mt-1 text-lg font-bold">{n.plan_name}</p>
            <p className="text-sm text-ink-2">
              {n.slots_left == null ? "Unlimited tournaments" : `${plural(n.slots_left, "tournament", "tournaments")} left`}
              {" · "}
              {n.days_left == null ? "no end date" : `${plural(n.days_left, "day", "days")} left (ends ${fmtDate(n.ends_at)})`}
            </p>
          </>
        ) : p.open_tournament ? (
          <>
            <p className="mt-1 text-lg font-bold">Finishing your last tournament</p>
            <p className="text-sm text-ink-2">Your plan has no new tournaments left, but you stay host of the one below until you submit its results.</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-lg font-bold">Your plan has ended</p>
            <p className="text-sm text-ink-2">Your tournaments stay on PULSE. Choose a plan to host again.</p>
          </>
        )}
      </div>
      {p.open_tournament && (
        <div className="min-w-0 text-sm">
          <Pill tone="warn">One at a time</Pill>
          <p className="mt-1.5 text-ink-2">
            <Link href={`/host/t/${p.open_tournament.id}`} className="font-semibold text-ink hover:underline">{p.open_tournament.name}</Link>
            {" "}isn&apos;t ended yet. Submit its results to create your next one.
          </p>
        </div>
      )}
      {(!n || active.length === 0) && <ButtonLink href="/host/register" variant="secondary">See host plans</ButtonLink>}
    </Card>
  );
}
