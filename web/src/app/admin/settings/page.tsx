import { Card, LevelBadge, PageHeader } from "@/components/ui";
import { DIVISION_LABEL, type Division } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ThresholdForm } from "../widgets";

export const metadata = { title: "Thresholds · Admin" };

export default async function SettingsPage() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const [{ data: cfg }, { data: dist }] = await Promise.all([
    supabase.from("rating_config").select("division, pro_min, medium_min, hysteresis").order("division"),
    supabase.from("player_levels").select("division, level"),
  ]);
  const count = (d: string, l: string | null) => (dist ?? []).filter((x) => x.division === d && x.level === l).length;

  return (
    <div className="space-y-6">
      <PageHeader title="Level thresholds"
        sub="Ratings are re-centred so the average player is always 5.0. Levels follow these cut-offs. Moving up happens at the threshold; dropping down needs the rating to fall below the threshold by the drop buffer, so nobody can lose a few games on purpose to slip down a category." />
      {(cfg ?? []).map((c) => (
        <Card key={c.division} className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lg font-bold">{DIVISION_LABEL[c.division as Division]}</p>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(["pro", "medium", "beginner"] as const).map((l) => <LevelBadge key={l} level={l} prefix={`${count(c.division, l)}`} />)}
              <LevelBadge level={null} prefix={`${count(c.division, null)}`} />
            </div>
          </div>
          <ThresholdForm division={c.division as Division} pro={Number(c.pro_min)} medium={Number(c.medium_min)} hysteresis={Number(c.hysteresis)} />
        </Card>
      ))}
    </div>
  );
}
