import { Card, PageHeader } from "@/components/ui";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Audit log · Admin" };

const LABEL: Record<string, string> = {
  grant_host: "Granted host", revoke_host: "Revoked host", recognise_tournament: "Recognised tournament",
  unrecognise_tournament: "Un-recognised tournament", edit_score: "Corrected score", void_match: "Voided match",
  merge_players: "Merged players", remove_player: "Removed player", restore_player: "Restored player",
  update_player: "Edited player", set_level_floor: "Set level floor", set_rating_config: "Changed thresholds",
  queue_recompute: "Recomputed ratings", review_sandbag_flag: "Reviewed flag", submit_tournament: "Host submitted results",
  withdraw_entry: "Host withdrew a team", approve_claim: "Approved profile claim", reject_claim: "Declined profile claim",
  claim_profile_by_email: "Profile linked by email", set_player_contact: "Set player contact", publish_rating_run: "Published ratings", discard_rating_run: "Discarded a rating run",
  set_rating_review: "Changed rating review", set_levels_source: "Changed where levels come from", set_promotion_rule: "Changed the move-up rule",
};

export default async function AuditPage() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("audit_log").select("id, at, actor_email, action, detail, reason").order("at", { ascending: false }).limit(200);
  return (
    <div className="space-y-6">
      <PageHeader title="Audit log" sub="Every correction to the record, who made it and why. It can't be edited or deleted." />
      <Card className="divide-y divide-line">
        {(data ?? []).map((a) => (
          <div key={a.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{LABEL[a.action] ?? a.action}</span>
              <span className="text-xs text-ink-3">{new Date(a.at).toLocaleString("en-IN")} · {a.actor_email ?? "system"}</span>
            </div>
            {a.reason && <p className="text-ink-2">“{a.reason}”</p>}
            <p className="break-all font-mono text-[11px] text-ink-3">{JSON.stringify(a.detail)}</p>
          </div>
        ))}
        {!(data ?? []).length && <p className="px-4 py-5 text-sm text-ink-2">Nothing yet.</p>}
      </Card>
    </div>
  );
}
