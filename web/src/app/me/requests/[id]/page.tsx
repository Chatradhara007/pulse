import { redirect } from "next/navigation";
import { Card, Notice, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { categoryLabel, type Division, fmtDate, type Level } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { RequestActions } from "../../actions";

export const metadata = { title: "Partner request" };

/** Where the "Accept or decline" email button lands. */
export default async function RequestPage({ params }: PageProps<"/me/requests/[id]">) {
  const { id } = await params;
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent(`/me/requests/${id}`)}`);
  if (!me.player_id) redirect(`/me/profile?next=${encodeURIComponent(`/me/requests/${id}`)}`);

  const supabase = await createClient();
  const { data } = await supabase.from("partner_requests")
    .select("id, status, expires_at, to_player, players!partner_requests_from_player_fkey(full_name), tournaments(id, name, starts_on, venue), tournament_categories(division, level)")
    .eq("id", id).maybeSingle();
  const q = data as unknown as {
    id: string; status: string; expires_at: string; to_player: string; players: { full_name: string };
    tournaments: { id: string; name: string; starts_on: string; venue: string };
    tournament_categories: { division: Division; level: Level };
  } | null;

  return (
    <div className="mx-auto max-w-md space-y-5">
      <PageHeader back={{ href: "/me", label: "Me" }} title="Partner request" />
      {!q || q.to_player !== me.player_id ? (
        <Notice tone="danger">This request isn&apos;t for the account you&apos;re signed in with ({me.email}).</Notice>
      ) : (
        <Card className="space-y-4 p-5">
          <p className="text-[15px]">
            <b>{q.players.full_name}</b> wants to play <b>{categoryLabel(q.tournament_categories.division, q.tournament_categories.level)}</b> with
            you at <b>{q.tournaments.name}</b>, {fmtDate(q.tournaments.starts_on)}{q.tournaments.venue ? `, ${q.tournaments.venue}` : ""}.
          </p>
          {q.status !== "pending" ? <Notice tone="warn">This request is {q.status}.</Notice>
            : new Date(q.expires_at) < new Date() ? <Notice tone="warn">This request has expired.</Notice>
            : <RequestActions requestId={q.id} onDoneHref={`/tournaments/${q.tournaments.id}`} />}
        </Card>
      )}
    </div>
  );
}
