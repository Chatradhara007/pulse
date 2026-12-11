import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, Notice, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { categoryLabel, type Division, fmtDate, type Level } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { RequestActions } from "../../actions";

export const metadata = { title: "Partner request" };

/** Where a partner invite (notification, or an older email) lands. */
export default async function RequestPage({ params }: PageProps<"/me/requests/[id]">) {
  const { id } = await params;
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent(`/me/requests/${id}`)}`);
  if (!me.player_id) redirect(`/me/profile?next=${encodeURIComponent(`/me/requests/${id}`)}`);

  const supabase = await createClient();
  const { data } = await supabase.from("partner_requests")
    .select("id, status, expires_at, to_player, players!partner_requests_from_player_fkey(full_name), tournaments!partner_requests_tournament_id_fkey(id, name, starts_on, venue, status), tournament_categories!partner_requests_category_id_fkey(division, level)")
    .eq("id", id).maybeSingle();
  const q = data as unknown as {
    id: string; status: string; expires_at: string; to_player: string; players: { full_name: string };
    tournaments: { id: string; name: string; starts_on: string; venue: string; status: string };
    tournament_categories: { division: Division; level: Level };
  } | null;

  const closed = q ? closedMessage(q.status, q.expires_at, q.players.full_name, q.tournaments.status) : null;

  return (
    <div className="mx-auto max-w-md space-y-5">
      <PageHeader back={{ href: "/me/notifications", label: "Notifications" }} title="Partner request" />
      {!q || q.to_player !== me.player_id ? (
        <Notice tone="danger">This request isn&apos;t for the account you&apos;re signed in with ({me.email}).</Notice>
      ) : (
        <Card className="space-y-4 p-5">
          <p className="text-[15px]">
            <b>{q.players.full_name}</b> wants to play <b>{categoryLabel(q.tournament_categories.division, q.tournament_categories.level)}</b> with
            you at <b>{q.tournaments.name}</b>, {fmtDate(q.tournaments.starts_on)}{q.tournaments.venue ? `, ${q.tournaments.venue}` : ""}.
          </p>
          {closed ? (
            <Notice tone="warn" title={closed.title}>
              <p>{closed.body}</p>
              <Link href={`/tournaments/${q.tournaments.id}`} className="mt-1 inline-block font-semibold underline">Go to the tournament</Link>
            </Notice>
          ) : <RequestActions requestId={q.id} onDoneHref={`/tournaments/${q.tournaments.id}`} />}
        </Card>
      )}
    </div>
  );
}

/** A plain-words reason when an invite can no longer be answered. */
function closedMessage(status: string, expiresAt: string, from: string, tournamentStatus: string) {
  if (tournamentStatus === "cancelled") return { title: "This tournament was cancelled", body: "The host cancelled the event, so this invite is closed." };
  switch (status) {
    case "pending":
      return new Date(expiresAt) < new Date()
        ? { title: "This invitation has expired", body: `It wasn't answered in time. If you'd still like to play, ask ${from} to send a new one, or register yourself.` }
        : null;
    case "accepted": return { title: "You've already accepted", body: `You and ${from} are registered together.` };
    case "declined": return { title: "You declined this invitation", body: "If you change your mind, register from the tournament page." };
    case "expired": return { title: "This invitation has expired", body: `It wasn't answered in time. If you'd still like to play, ask ${from} to send a new one, or register yourself.` };
    default: return { title: "This invitation is no longer available", body: `${from} may have withdrawn it, or you've already teamed up with someone else. You can still register yourself.` };
  }
}
