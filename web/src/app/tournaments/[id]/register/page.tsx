import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Notice, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { divisionAllows, type Division, fmtDateRange, genderOnly } from "@/lib/format";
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
  const { data: divRows } = await supabase.from("tournament_categories").select("division").eq("tournament_id", id);
  const divisions = (divRows ?? []).map((c) => c.division as Division);
  const gender = player?.gender as "M" | "F" | undefined;
  const shutOut = divisions.length > 0 && !divisions.some((d) => divisionAllows(d, gender));
  const onlyFor = genderOnly(divisions);

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader back={{ href: `/tournaments/${id}`, label: t.name }} title="Register"
        sub={`${t.name} · ${fmtDateRange(t.starts_on, t.ends_on)}`} />
      {shutOut ? (
        <Notice tone="warn" title={onlyFor === "Women only" ? "This tournament is for women only" : onlyFor === "Men only" ? "This tournament is for men only" : "No category here is open to you"}>
          <p>None of its categories accept {gender === "M" ? "men" : "women"}, so you can&apos;t register for it.</p>
          <Link href="/tournaments" className="mt-1 inline-block font-semibold underline">Find another tournament</Link>
        </Notice>
      ) : (cats ?? []).length === 0 ? (
        <Notice tone="warn" title="Nothing to register for">
          <p>There are no categories you can enter here right now.</p>
          <Link href={`/tournaments/${id}`} className="mt-1 inline-block font-semibold underline">Back to the tournament</Link>
        </Notice>
      ) : <RegisterWizard tournamentId={id} categories={(cats ?? []) as EligibleCategory[]} myGender={player?.gender ?? "M"} pickleball={t.sport !== "padel"} formats={formats} />}
      {t.sport === "padel" && (
        <p className="text-xs text-ink-3">Matches may be filmed. PULSE makes stats and clips of you only if you agree in your <Link href="/me/profile#video" className="font-semibold underline">video settings</Link>.</p>
      )}
    </div>
  );
}
