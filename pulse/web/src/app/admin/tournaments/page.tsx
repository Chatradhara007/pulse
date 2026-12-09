import Link from "next/link";
import { Card, LiveBadge, PageHeader, Pill } from "@/components/ui";
import { fmtDate, STATUS_LABEL, type TournamentStatus } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Tournaments · Admin" };

export default async function AdminTournaments() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("tournaments").select("id, name, starts_on, status, recognised").order("starts_on", { ascending: false }).limit(300);
  const rows = (data ?? []) as { id: string; name: string; starts_on: string; status: TournamentStatus; recognised: boolean }[];
  const review = rows.filter((t) => t.status === "submitted" && !t.recognised);

  return (
    <div className="space-y-6">
      <PageHeader title="Tournaments" sub="Recognising a tournament makes its results count toward ratings. Hosts can't do this themselves." />
      <Card className="divide-y divide-line">
        {[...review, ...rows.filter((t) => !review.includes(t))].map((t) => (
          <Link key={t.id} href={`/admin/tournaments/${t.id}`} className="flex flex-wrap items-center gap-2 px-4 py-3 hover:bg-surface-2">
            <span className="min-w-0 flex-1 font-semibold">{t.name}</span>
            <span className="text-sm text-ink-3">{fmtDate(t.starts_on)}</span>
            {t.status === "live" ? <LiveBadge /> : <Pill>{STATUS_LABEL[t.status]}</Pill>}
            {t.recognised ? <Pill tone="brand">Rated</Pill> : t.status === "submitted" ? <Pill tone="warn">Needs review</Pill> : null}
          </Link>
        ))}
      </Card>
    </div>
  );
}
