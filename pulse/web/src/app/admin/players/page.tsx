import Link from "next/link";
import { Card, inputCls, PageHeader, Pill, Section } from "@/components/ui";
import { fmtRating } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Players · Admin" };

export default async function AdminPlayers({ searchParams }: PageProps<"/admin/players">) {
  if (!(await isAdmin())) return null;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const supabase = await createClient();
  const [{ data: rows }, { data: dups }] = await Promise.all([
    supabase.rpc("admin_players", { p_query: q, p_limit: 100 }),
    supabase.rpc("admin_duplicate_candidates", { p_limit: 50 }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Players" sub="Search by name, id, email or phone. Players are never deleted, because matches reference them; you can remove or merge them." />
      <form action="/admin/players"><input name="q" defaultValue={q} placeholder="Search players" className={inputCls} aria-label="Search players" /></form>

      <Card className="divide-y divide-line">
        {(rows ?? []).map((p) => (
          <Link key={p.id} href={`/admin/players/${p.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-surface-2">
            <span className="w-16 font-mono text-xs text-ink-3">{p.id}</span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{p.full_name}</span>
              <span className="block text-xs text-ink-3">{[p.gender === "M" ? "Men's" : "Women's", p.email, p.phone].filter(Boolean).join(" · ")}</span>
            </span>
            {!p.has_account && <Pill>No account</Pill>}
            {p.merged_into && <Pill tone="warn">Merged → {p.merged_into}</Pill>}
            {p.removed_at && <Pill tone="danger">Removed</Pill>}
            <span className="w-12 text-right font-bold tabular">{fmtRating(p.rating)}</span>
          </Link>
        ))}
        {!(rows ?? []).length && <p className="px-4 py-5 text-sm text-ink-2">No players found.</p>}
      </Card>

      <Section title="Possible duplicates">
        <p className="text-sm text-ink-2">The same person under two records gets two wrong ratings. Open both and merge the duplicate into the real one.</p>
        <Card className="divide-y divide-line">
          {(dups ?? []).length ? dups!.map((d) => (
            <div key={`${d.a}-${d.b}`} className="px-4 py-3 text-sm">
              <p><Link href={`/admin/players/${d.a}`} className="font-semibold hover:underline">{d.a_name}</Link> ({d.a}) ↔{" "}
                <Link href={`/admin/players/${d.b}`} className="font-semibold hover:underline">{d.b_name}</Link> ({d.b})</p>
              <p className="text-xs text-ink-3">{d.why} · confidence {Math.round(Number(d.confidence) * 100)}%</p>
            </div>
          )) : <p className="px-4 py-5 text-sm text-ink-2">No likely duplicates right now.</p>}
        </Card>
      </Section>
    </div>
  );
}
