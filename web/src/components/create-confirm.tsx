"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { plural } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

/** One paid plan as my_host_plan() returns it. */
export type HostPlanRow = {
  id: string; plan_code: string; plan_name: string; quota: number | null; held: number; used: number;
  slots_left: number | null; days_left: number | null; ends_at: string | null; starts_at: string; can_create: boolean;
};
export type MyHostPlan = {
  exempt: boolean;
  next: HostPlanRow | null;
  plans: HostPlanRow[];
  open_tournament: { id: string; name: string; status: string } | null;
};

export type SummaryLine = [label: string, value: ReactNode];

/**
 * The last step before a plan host creates a tournament: what they picked, what
 * it costs their plan, and the one-at-a-time rule. Admins and admin-granted
 * hosts skip it (nothing changes for them). The database enforces every rule
 * again on insert; this only stops a mistaken tap.
 */
export function useCreateConfirm() {
  const [pending, setPending] = useState<{ lines: SummaryLine[]; plan: HostPlanRow; run: () => void } | null>(null);
  const [checking, setChecking] = useState(false);

  async function confirmThen(lines: SummaryLine[], run: () => void, onError: (m: string) => void) {
    setChecking(true);
    const { data, error } = await createClient().rpc("my_host_plan");
    setChecking(false);
    if (error) { onError(error.message); return; }
    const p = data as unknown as MyHostPlan;
    if (p.exempt) { run(); return; }
    if (p.open_tournament) {
      onError(`"${p.open_tournament.name}" isn't ended yet. Submit its results (or cancel it) before you create another tournament.`);
      return;
    }
    if (!p.next) { onError("Your host plan has no tournaments left or has ended. Choose a plan at Register as host to host again."); return; }
    setPending({ lines, plan: p.next, run });
  }

  const dialog = pending && (
    <CreateConfirmDialog lines={pending.lines} plan={pending.plan}
      onCancel={() => setPending(null)}
      onConfirm={() => { const r = pending.run; setPending(null); r(); }} />
  );
  return { confirmThen, dialog, checking };
}

function CreateConfirmDialog({ lines, plan, onCancel, onConfirm }: {
  lines: SummaryLine[]; plan: HostPlanRow; onCancel: () => void; onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);

  const after = plan.slots_left == null ? null : plan.slots_left - 1;
  const leftText = after == null
    ? "Unlimited tournaments on your plan."
    : after === 0 ? "This is the last tournament on your plan." : `After this you'll have ${plural(after, "tournament", "tournaments")} left.`;
  const daysText = plan.days_left == null
    ? "No end date: your plan lasts until you end this tournament."
    : `${plural(plan.days_left, "day", "days")} left before your ${plan.plan_name} plan ends.`;

  const items: { title: string; body: ReactNode }[] = [
    {
      title: "Check your tournament.",
      body: (
        <dl className="mt-2 divide-y divide-line rounded-xl border border-line">
          {lines.map(([k, v]) => (
            <div key={k} className="flex gap-3 px-3.5 py-2.5 text-sm">
              <dt className="w-28 shrink-0 text-ink-3">{k}</dt>
              <dd className="min-w-0 flex-1 font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      ),
    },
    { title: leftText, body: daysText },
    {
      title: "One tournament at a time.",
      body: "You can't create another tournament until this one is ended. It counts as done only when you press Submit results.",
    },
    ...(plan.days_left != null ? [{
      title: "You stay the host until you end it.",
      body: "If your plan ends while this tournament is still running, you keep running it until you submit its results.",
    }] : []),
    {
      title: "Cancelling gives the slot back only before play.",
      body: "Cancel before any match is finished and the tournament is not counted. Once a match is finished, it counts.",
    },
  ];

  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onCancel(); }}
      aria-labelledby="create-confirm-title"
      className="m-auto max-h-[88vh] w-[min(92vw,560px)] overflow-hidden rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <div className="flex max-h-[88vh] flex-col">
        <div className="flex items-start justify-between gap-4 px-6 pt-6 md:px-8 md:pt-8">
          <h2 id="create-confirm-title" className="text-[24px] font-bold leading-tight tracking-tight md:text-[28px]">
            Before you create, read this first.
          </h2>
          <button type="button" onClick={onCancel} aria-label="Close"
            className="-mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-2xl leading-none text-ink-3 hover:bg-surface-2 hover:text-ink">×</button>
        </div>
        <ol className="flex-1 divide-y divide-line overflow-y-auto px-6 md:px-8">
          {items.map((it, i) => (
            <li key={it.title} className="py-4">
              <p className="font-bold"><span className="score mr-1.5 text-brand">{i + 1}.</span>{it.title}</p>
              <div className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{it.body}</div>
            </li>
          ))}
        </ol>
        <div className="space-y-2 border-t border-line px-6 py-5 md:px-8">
          <Button type="button" className="w-full rounded-full text-base font-bold uppercase tracking-[0.06em]" onClick={onConfirm}>
            Continue, create it
          </Button>
          <Button type="button" variant="secondary" className="w-full rounded-full" onClick={onCancel}>Go back and change something</Button>
          <p className="pt-1 text-center text-xs text-ink-3">
            Plan details any time on your <Link href="/host" className="underline">host page</Link>.
          </p>
        </div>
      </div>
    </dialog>
  );
}
