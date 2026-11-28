import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { fmtDateRange } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { RegisterWizard, type EligibleCategory } from "./wizard";

export const metadata = { title: "Register" };

export default async function RegisterPage({ params }: PageProps<"/tournaments/[id]/register">) {
  const { id } = await params;
  const me = await getWhoami();
  const back = `/tournaments/${id}/register`;
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent(back)}`);
  if (!me.player_id) redirect(`/me/profile?next=${encodeURIComponent(back)}`);

  const supabase = await createClient();
  const { data: t } = await supabase.from("tournaments")
    .select("id, name, venue, starts_on, ends_on, status, sport").eq("id", id).maybeSingle();
  if (!t) notFound();
  const { data: cats } = await supabase.rpc("eligible_categories", { p_tournament: id });
  const { data: player } = await supabase.from("players").select("gender").eq("id", me.player_id).single();
  const { data: fmts } = await supabase.from("tournament_categories").select("id, format").eq("tournament_id", id);
  const formats = Object.fromEntries((fmts ?? []).map((c) => [c.id, c.format as string]));

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader back={{ href: `/tournaments/${id}`, label: t.name }} title="Register"
        sub={`${t.name} · ${fmtDateRange(t.starts_on, t.ends_on)}`} />
      <RegisterWizard tournamentId={id} categories={(cats ?? []) as EligibleCategory[]} myGender={player?.gender ?? "M"} pickleball={t.sport === "pickleball"} formats={formats} />
    </div>
  );
}
