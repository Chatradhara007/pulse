import Link from "next/link";
import { Card, Notice, PageHeader, Pill, Section } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { RecomputeButton } from "./widgets";

export const metadata = { title: "Admin" };

type Health = {
  run: { id: number; finished_at: string; n_players: number; n_matches: number; components: number; steps: number; engine_version: string; gamma: number; tau: number } | null;
  latest: { id: number; status: string; phase: string; steps: number; error: string | null; queued_at: string; reason: string } | null;
  seedable: number; mean_sd: number | null; single_partner: number; players: number; with_account: number;
  awaiting_review: number; open_flags: number; emails_failed: number;
};

export default async function AdminHome() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const [{ data: h }, { data: dups }, { data: review }] = await Promise.all([
    supabase.rpc("admin_health"),
    supabase.rpc("admin_duplicate_candidates", { p_limit: 5 }),
    supabase.from("tournaments").select("id, name, starts_on").eq("status", "submitted").eq("recognised", false).order("starts_on"),
  ]);
  const health = h as unknown as Health;
  const run = health.run;
  const busy = health.latest && ["queued", "running"].includes(health.latest.status);

  const tiles = [
    ["Players", health.players, `${health.with_account} with accounts`],
    ["Rated", run?.n_players ?? 0, `${health.seedable} confident enough to seed`],
    ["Average range", health.mean_sd != null ? `±${health.mean_sd}` : "–", "rating points"],
    ["One scale?", run ? (run.components === 1 ? "Yes" : `No (${run.components})`) : "–", "comparable pools"],
  ] as const;

  return (
    <div className="space-y-7">
      <PageHeader title="Admin" sub="You control the record. Ratings follow from it; nobody sets one by hand." />

      {run && run.components > 1 && (
        <Notice tone="warn" title={`Ratings sit on ${run.components} separate scales`}>
          Some groups of players have never played each other (typically men&apos;s vs women&apos;s). Ratings within a group are fine,
          but don&apos;t compare across groups. Fix it by scheduling events that mix them: mixed doubles or open draws.
        </Notice>
      )}
      {health.single_partner > 0 && (
        <Notice tone="warn">
          {health.single_partner} rated players have only ever had one partner, so the data rates the pair, not the person.
          Americano or random-partner events separate them.
        </Notice>
      )}
      {health.emails_failed > 0 && <Notice tone="danger">{health.emails_failed} emails failed to send. Check the email settings.</Notice>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([k, v, s]) => (
          <Card key={k} className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">{k}</p>
            <p className="mt-1 text-2xl font-black tabular">{v}</p>
            <p className="text-xs text-ink-3">{s}</p>
          </Card>
        ))}
      </div>

      <Section title="Rating engine">
        <Card className="space-y-3 p-5 text-sm">
          {run ? (
            <p>Last published run <b>#{run.id}</b> on {fmtDate(run.finished_at)}: {run.n_players} players from {run.n_matches} matches,
              {" "}{run.steps} steps, engine {run.engine_version}, γ={run.gamma}, τ={run.tau}.</p>
          ) : <p>No ratings published yet.</p>}
          {health.latest && health.latest.id !== run?.id && (
            <p className="flex flex-wrap items-center gap-2">
              Run #{health.latest.id}:
              <Pill tone={health.latest.status === "failed" ? "danger" : "warn"}>{health.latest.status} · {health.latest.phase}</Pill>
              {health.latest.error && <span className="text-danger">{health.latest.error}</span>}
            </p>
          )}
          <RecomputeButton disabled={!!busy} />
          <p className="text-xs text-ink-3">Runs start automatically when you recognise a tournament, correct a score, void a match or merge players. A full refit takes about a minute.</p>
        </Card>
      </Section>

      <div className="grid grid-cols-1 gap-7 md:grid-cols-2">
        <Section title="Waiting for your review" action={<Link href="/admin/tournaments" className="text-sm font-semibold text-brand">All</Link>}>
          <Card className="divide-y divide-line">
            {(review ?? []).length ? review!.map((t) => (
              <Link key={t.id} href={`/admin/tournaments/${t.id}`} className="flex justify-between px-4 py-3 text-sm hover:bg-surface-2">
                <span className="font-semibold">{t.name}</span><span className="text-ink-3">{fmtDate(t.starts_on)}</span>
              </Link>
            )) : <p className="px-4 py-5 text-sm text-ink-2">Nothing to review.</p>}
          </Card>
        </Section>

        <Section title="Possible duplicates" action={<Link href="/admin/players?dups=1" className="text-sm font-semibold text-brand">All</Link>}>
          <Card className="divide-y divide-line">
            {(dups ?? []).length ? dups!.map((d) => (
              <div key={`${d.a}-${d.b}`} className="px-4 py-3 text-sm">
                <p><Link href={`/admin/players/${d.a}`} className="font-semibold hover:underline">{d.a_name}</Link> ({d.a})
                  {" "}↔ <Link href={`/admin/players/${d.b}`} className="font-semibold hover:underline">{d.b_name}</Link> ({d.b})</p>
                <p className="text-xs text-ink-3">{d.why} · {Math.round(Number(d.confidence) * 100)}%</p>
              </div>
            )) : <p className="px-4 py-5 text-sm text-ink-2">No likely duplicates.</p>}
          </Card>
        </Section>
      </div>

      {health.open_flags > 0 && (
        <Notice tone="warn">
          <Link href="/admin/flags" className="font-semibold underline">{health.open_flags} possible sandbaggers</Link> to review:
          players rating well above the category they entered.
        </Notice>
      )}
    </div>
  );
}
