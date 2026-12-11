import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, LevelBadge, Notice, PageHeader, Pill, Section } from "@/components/ui";
import { DIVISION_LABEL, type Division, fmtRating, type Level, ratingRange } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { FloorEditor, MergeForm, PlayerContactForm, PlayerEditForm, ReasonButton } from "../../widgets";

export const metadata = { title: "Player · Admin" };

export default async function AdminPlayer({ params }: PageProps<"/admin/players/[id]">) {
  if (!(await isAdmin())) return null;
  const { id } = await params;
  const supabase = await createClient();
  const { data: p } = await supabase.from("players")
    .select("id, full_name, gender, city, user_id, aliases, merged_into, removed_at, created_at").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [{ data: c }, { data: r }, { data: levels }] = await Promise.all([
    supabase.from("player_contacts").select("email, phone").eq("player_id", id).maybeSingle(),
    supabase.from("current_ratings").select("rating, sd, n_matches, n_partners, entry_category, main_partner, partner_corr").eq("player_id", id).maybeSingle(),
    supabase.from("player_levels").select("division, level, rating_level, floor").eq("player_id", id),
  ]);
  const divisions: Division[] = p.gender === "M" ? ["MD", "XD", "OD"] : ["WD", "XD", "OD"];
  const floors = Object.fromEntries((levels ?? []).filter((l) => l.floor).map((l) => [l.division, l.floor])) as Partial<Record<Division, Level>>;

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/admin/players", label: "Players" }} title={p.full_name}
        sub={<>{p.id} · {c?.email ?? "no email"} · {c?.phone ?? "no phone"} · <Link className="text-brand" href={`/players/${p.id}`}>Public profile</Link></>} />
      <div className="flex flex-wrap gap-2">
        {p.user_id ? <Pill tone="brand">Has an account</Pill> : <Pill>No sign-in account</Pill>}
        {p.merged_into && <Pill tone="warn">Merged into {p.merged_into}</Pill>}
        {p.removed_at && <Pill tone="danger">Removed</Pill>}
        {p.aliases?.length > 0 && <Pill>Also: {p.aliases.join(", ")}</Pill>}
      </div>

      <Section title="Rating">
        <Card className="space-y-2 p-5 text-sm">
          {r ? (
            <>
              <p><span className="text-3xl score font-bold">{fmtRating(r.rating)}</span> <span className="text-ink-2">likely {ratingRange(r.rating, r.sd)} · {r.n_matches} matches · {r.n_partners} partners · first entered {r.entry_category}</span></p>
              {r.n_partners !== null && r.n_partners <= 1 && (
                <Notice tone="warn">Only one partner ever: the data rates the pair, not this person (partner correlation {Number(r.partner_corr).toFixed(2)}).</Notice>
              )}
            </>
          ) : <p className="text-ink-2">Unrated: no matches in recognised tournaments.</p>}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(levels ?? []).map((l) => <LevelBadge key={l.division} level={l.level as Level | null} prefix={DIVISION_LABEL[l.division as Division]} />)}
          </div>
          <p className="text-xs text-ink-3">There is no way to set a rating. To change it, correct the match record (scores, voids, merges) and the engine recomputes.</p>
        </Card>
      </Section>

      <Section title="Level floor">
        <Card className="space-y-3 p-5">
          <p className="text-sm text-ink-2">A floor stops a known strong player from entering low categories, for example a pro with a new account. It&apos;s a minimum category, not a rating.</p>
          <FloorEditor playerId={p.id} divisions={divisions} floors={floors} />
        </Card>
      </Section>

      <Section title="Details"><Card className="p-5"><PlayerEditForm id={p.id} name={p.full_name} gender={p.gender} city={p.city} /></Card></Section>

      {!p.merged_into && !p.user_id && (
        <Section title="Link to a sign-in">
          <Card className="space-y-3 p-5">
            <p className="text-sm text-ink-2">This player has no account yet. Add the Gmail they will use and, when they sign in, their account joins this profile with its matches and rating.</p>
            <PlayerContactForm id={p.id} />
          </Card>
        </Section>
      )}

      {!p.merged_into && (
        <Section title="Merge duplicate">
          <Card className="space-y-3 p-5">
            <p className="text-sm text-ink-2">If this record is a duplicate of another player, merge it into the real one. Two people who played in the same match can never be merged.</p>
            <MergeForm sourceId={p.id} />
          </Card>
        </Section>
      )}

      <Section title="Remove">
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-ink-2">{p.removed_at ? "This player is removed from search and registration. Their past matches stay." : "Hides the player from search and withdraws their open entries. Past matches stay in the record."}</p>
          <ReasonButton fn="set_player_removed" args={{ p_player: p.id, p_removed: !p.removed_at }}
            label={p.removed_at ? "Restore player" : "Remove player"} variant={p.removed_at ? "secondary" : "danger"}
            prompt={p.removed_at ? "Restore this player?" : "Remove this player?"} />
        </Card>
      </Section>
    </div>
  );
}
