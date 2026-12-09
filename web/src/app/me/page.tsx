import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar, Button, ButtonLink, Card, Empty, LevelBadge, Notice, PageHeader, Pill, Section } from "@/components/ui";
import { PlayerAnalytics } from "@/components/player-analytics";
import { getWhoami } from "@/lib/auth";
import {
  categoryLabel, DIVISION_LABEL, type Division, fmtDate, fmtRating, type Level, ratingRange, SEEDABLE_SD,
} from "@/lib/format";
import { RATINGS_PUBLIC } from "@/lib/flags";
import { createClient } from "@/lib/supabase/server";
import { ClaimCard, RequestActions, WithdrawButton } from "./actions";

export const metadata = { title: "Profile" };

type MyEntry = {
  id: string; status: string; created_at: string;
  tournaments: { id: string; name: string; starts_on: string; status: string };
  tournament_categories: { division: Division; level: Level };
  entry_players: { player_id: string; active: boolean; players: { full_name: string } }[];
  partner_requests: { status: string; to_player: string; expires_at: string }[];
};

export default async function MePage() {
  const me = await getWhoami();
  if (!me.signed_in) redirect("/login?next=/me");
  const supabase = await createClient();

  if (!me.player_id) {
    return (
      <div className="mx-auto max-w-md space-y-5">
        <PageHeader title="Welcome to PULSE" sub={me.email} />
        <Card className="space-y-3 p-5">
          <p className="font-bold">One quick step</p>
          <p className="text-sm text-ink-2">Add your name, phone and whether you play men&apos;s or women&apos;s. You only do this once.</p>
          <ButtonLink href="/me/profile" className="w-full">Complete my profile</ButtonLink>
        </Card>
        <SignOut />
      </div>
    );
  }

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const fortnightAgo = new Date(now.getTime() - 14 * 864e5).toISOString();
  const [player, rating, levels, incoming, myEntryIds, candidates, myClaim] = await Promise.all([
    supabase.from("players").select("id, full_name, city").eq("id", me.player_id).single(),
    supabase.from("current_ratings").select("rating, sd, n_matches, entry_category").eq("player_id", me.player_id).maybeSingle(),
    supabase.from("player_levels").select("division, level").eq("player_id", me.player_id),
    supabase.from("partner_requests")
      .select("id, expires_at, from_player, players!partner_requests_from_player_fkey(full_name), tournaments(name, starts_on), tournament_categories(division, level)")
      .eq("to_player", me.player_id).eq("status", "pending").gt("expires_at", new Date().toISOString()),
    supabase.from("entry_players").select("entry_id").eq("player_id", me.player_id).eq("active", true),
    supabase.rpc("claim_candidates"),
    supabase.rpc("my_claim"),
  ]);
  const claim = (myClaim.data ?? [])[0] ?? null;

  const ids = (myEntryIds.data ?? []).map((r) => r.entry_id);
  // Name every relationship: entries reaches tournaments and categories both directly and
  // through entry_players, and an unnamed embed is ambiguous, which made this list silently empty.
  const { data: entries, error: entriesError } = ids.length
    ? await supabase.from("entries")
      .select("id, status, created_at, tournaments!entries_tournament_id_fkey(id, name, starts_on, status), tournament_categories!entries_category_id_fkey(division, level), entry_players!entry_players_entry_id_fkey(player_id, active, players!entry_players_player_id_fkey(full_name)), partner_requests!partner_requests_entry_id_fkey(status, to_player, expires_at)")
      .in("id", ids)
    : { data: [], error: null };
  if (entriesError) console.error("my registrations", entriesError.message);
  const mine = ((entries ?? []) as unknown as MyEntry[])
    .filter((e) => e.tournaments.starts_on >= today || ["open", "closed", "live"].includes(e.tournaments.status))
    .sort((a, b) => a.tournaments.starts_on.localeCompare(b.tournaments.starts_on));
  // Invites of mine that closed because the friend joined another team, while I can still re-register.
  const { data: closedRows } = await supabase.from("partner_requests")
    .select("id, responded_at, players!partner_requests_to_player_fkey(full_name), tournaments!partner_requests_tournament_id_fkey(id, name, status), tournament_categories!partner_requests_category_id_fkey(division, level)")
    .eq("from_player", me.player_id).eq("closed_reason", "joined_other_team")
    .gt("responded_at", fortnightAgo)
    .order("responded_at", { ascending: false });
  const entered = new Set(mine.map((e) => `${e.tournaments.id}:${e.tournament_categories.division}`));
  const partnerGone = ((closedRows ?? []) as unknown as {
    id: string; players: { full_name: string }; tournaments: { id: string; name: string; status: string };
    tournament_categories: { division: Division; level: Level };
  }[]).filter((x) => x.tournaments.status === "open" && !entered.has(`${x.tournaments.id}:${x.tournament_categories.division}`));
  const p = player.data!;
  const r = rating.data;
  const levelOf = new Map((levels.data ?? []).map((l) => [l.division as Division, l.level as Level | null]));

  type Incoming = {
    id: string; expires_at: string; players: { full_name: string };
    tournaments: { name: string; starts_on: string }; tournament_categories: { division: Division; level: Level };
  };

  return (
    <div className="space-y-7">
      <Card className="flex items-center gap-4 p-5">
        <Avatar name={p.full_name} size={56} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold">{p.full_name}</p>
          <p className="text-sm text-ink-2">{p.city} · {me.email}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[...levelOf].map(([d, l]) => <LevelBadge key={d} level={l} prefix={DIVISION_LABEL[d]} />)}
          </div>
        </div>
        {RATINGS_PUBLIC && <div className="text-right">
          <p className="text-3xl score font-bold">{fmtRating(r?.rating)}</p>
          <p className="text-xs text-ink-3">{r ? `${r.entry_category ? r.entry_category + " · " : ""}likely ${ratingRange(r.rating, r.sd)}` : "unrated"}</p>
        </div>}
      </Card>
      {RATINGS_PUBLIC && r && Number(r.sd) > SEEDABLE_SD && (
        <Notice tone="warn">Your rating is provisional: it&apos;s based on only {r.n_matches} matches. It gets sharper the more you play, especially with different partners.</Notice>
      )}
      <ClaimCard candidates={candidates.data ?? []} claim={claim} />
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={`/players/${p.id}`} variant="secondary">My public profile</ButtonLink>
        <ButtonLink href="/me/profile" variant="secondary">Edit details</ButtonLink>
      </div>

      <Section title="My game">
        <PlayerAnalytics supabase={supabase} playerId={p.id} self />
      </Section>

      {((incoming.data ?? []) as unknown as Incoming[]).length > 0 && (
        <Section title="Partner requests">
          <div className="space-y-3">
            {((incoming.data ?? []) as unknown as Incoming[]).map((q) => (
              <Card key={q.id} className="space-y-3 p-4">
                <p><b>{q.players.full_name}</b> wants to play <b>{categoryLabel(q.tournament_categories.division, q.tournament_categories.level)}</b> with you at <b>{q.tournaments.name}</b> ({fmtDate(q.tournaments.starts_on)}).</p>
                <p className="text-xs text-ink-3">Expires {fmtDate(q.expires_at)}</p>
                <RequestActions requestId={q.id} />
              </Card>
            ))}
          </div>
        </Section>
      )}

      <Section className="scroll-mt-24" id="registrations" title="My registrations" action={<Link href="/tournaments" className="text-sm font-semibold text-brand">Find tournaments</Link>}>
        {partnerGone.map((x) => (
          <Notice key={x.id} tone="warn" title={`${x.players.full_name} joined another team`}>
            <p>Your invite for {categoryLabel(x.tournament_categories.division, x.tournament_categories.level)} at {x.tournaments.name} was closed, so you&apos;re free to enter again.</p>
            <Link href={`/tournaments/${x.tournaments.id}/register`} className="mt-1 inline-block font-semibold underline">Pick another partner</Link>
          </Notice>
        ))}
        {mine.length ? (
          <div className="space-y-3">
            {mine.map((e) => {
              const mate = e.entry_players.find((x) => x.player_id !== me.player_id && x.active);
              const pending = e.partner_requests.find((x) => x.status === "pending");
              return (
                <Card key={e.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link href={`/tournaments/${e.tournaments.id}`} className="font-bold hover:underline">{e.tournaments.name}</Link>
                    <p className="text-sm text-ink-2">
                      {fmtDate(e.tournaments.starts_on)} · {categoryLabel(e.tournament_categories.division, e.tournament_categories.level)}
                    </p>
                    <div className="mt-1.5">
                      {e.status === "confirmed" && <Pill tone="brand">Confirmed with {mate?.players.full_name}</Pill>}
                      {e.status === "solo_pool" && <Pill tone="warn">Waiting for a random teammate</Pill>}
                      {e.status === "pending_partner" && <Pill tone="warn">Waiting for partner to accept{pending ? ` (until ${fmtDate(pending.expires_at)})` : ""}</Pill>}
                    </div>
                  </div>
                  {e.tournaments.status === "open" && <WithdrawButton entryId={e.id} label={e.status === "pending_partner" ? "Cancel request" : "Withdraw"} />}
                </Card>
              );
            })}
          </div>
        ) : <Empty title="No upcoming registrations" action={<ButtonLink href="/tournaments">Browse tournaments</ButtonLink>} />}
      </Section>

      <SignOut />
    </div>
  );
}

function SignOut() {
  return (
    <form action="/auth/signout" method="post">
      <Button variant="ghost" type="submit">Sign out</Button>
    </form>
  );
}
