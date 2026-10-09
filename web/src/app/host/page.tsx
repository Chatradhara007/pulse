import { NotAllowed } from "@/components/not-allowed";
import { TournamentCard, type TournamentRow } from "@/components/tournament-card";
import { ButtonLink, Empty, PageHeader, Section } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Host" };

export default async function HostHome() {
  const me = await getWhoami();
  if (!me.is_host) return <NotAllowed role="host" signedIn={me.signed_in} />;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("tournaments")
    .select("id, name, venue, starts_on, ends_on, status, recognised, registration_closes_at, tournament_categories(id)")
    .eq("host_user", user!.id).order("starts_on", { ascending: false });
  const rows = (data ?? []) as TournamentRow[];
  const active = rows.filter((t) => !["completed", "submitted"].includes(t.status));
  const done = rows.filter((t) => ["completed", "submitted"].includes(t.status));

  return (
    <div className="space-y-7">
      <PageHeader title="Host" sub="Run your tournaments: registration, draws, live scores, results."
        action={<ButtonLink href="/host/new">New tournament</ButtonLink>} />
      <Section title="Active">
        {active.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {active.map((t) => <ManageLink key={t.id} t={t} />)}
          </div>
        ) : <Empty title="No active tournaments" action={<ButtonLink href="/host/new">Create one</ButtonLink>}>Create a tournament, open registration, and players can sign up straight away.</Empty>}
      </Section>
      {done.length > 0 && (
        <Section title="Finished">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{done.map((t) => <ManageLink key={t.id} t={t} />)}</div>
        </Section>
      )}
    </div>
  );
}

function ManageLink({ t }: { t: TournamentRow }) {
  return <TournamentCard t={t} href={`/host/t/${t.id}`} />;
}
