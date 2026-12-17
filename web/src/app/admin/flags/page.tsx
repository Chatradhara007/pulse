import Link from "next/link";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { fmtDate, fmtRating } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ReasonButton } from "../widgets";

export const metadata = { title: "Flags · Admin" };

const LABEL: Record<string, string> = { Beginner: "Beginner", Intermediate: "Intermediate", Advanced: "Advanced" };

export default async function FlagsPage() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const { data: run } = await supabase.from("current_run_id").select("run_id").maybeSingle();
  const { data } = run?.run_id
    ? await supabase.from("sandbag_flags")
      .select("run_id, player_id, rating, entered, belongs_at, excess, reviewed_at, note, players(full_name)")
      .eq("run_id", run.run_id).order("excess", { ascending: false })
    : { data: [] };
  const rows = (data ?? []) as unknown as {
    run_id: number; player_id: string; rating: number; entered: string; belongs_at: string; excess: number;
    reviewed_at: string | null; note: string | null; players: { full_name: string };
  }[];

  return (
    <div className="space-y-6">
      <PageHeader title="Possible sandbaggers"
        sub="Confidently-rated players whose rating is at or above the average of the category above the one they first entered. A flag is a prompt to look, not a verdict. Usually the fix is a level floor." />
      {rows.length ? (
        <Card className="divide-y divide-line">
          {rows.map((f) => (
            <div key={f.player_id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-[12rem] flex-1">
                <Link href={`/admin/players/${f.player_id}`} className="font-semibold hover:underline">{f.players.full_name}</Link>
                <p className="text-xs text-ink-3">
                  Rated {fmtRating(f.rating)}: entered {LABEL[f.entered] ?? f.entered}, plays like {LABEL[f.belongs_at] ?? f.belongs_at} (+{Number(f.excess).toFixed(2)})
                </p>
              </div>
              {f.reviewed_at
                ? <Pill tone="brand">Reviewed {fmtDate(f.reviewed_at)}{f.note ? `: ${f.note}` : ""}</Pill>
                : <ReasonButton fn="review_sandbag_flag" args={{ p_run: f.run_id, p_player: f.player_id }} reasonArg="p_note"
                  label="Mark reviewed" prompt="What did you decide? (e.g. set Pro floor / legit improvement)" />}
            </div>
          ))}
        </Card>
      ) : <Empty title="No flags">Nobody currently rates well above the category they entered.</Empty>}
    </div>
  );
}
