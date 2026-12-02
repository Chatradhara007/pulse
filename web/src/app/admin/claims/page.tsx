import Link from "next/link";
import { Card, PageHeader, Pill, Section } from "@/components/ui";
import { isAdmin } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { ReasonButton } from "../widgets";

export const metadata = { title: "Profile claims · Admin" };

export default async function AdminClaims() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const [{ data: pending }, { data: done }] = await Promise.all([
    supabase.rpc("admin_claims", { p_status: "pending" }),
    supabase.rpc("admin_claims", { p_status: "approved" }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Profile claims"
        sub="People who signed up and say an imported profile is theirs. Approving folds their new record into the imported one, which keeps its matches and rating and becomes their account." />

      <Section title={`Waiting (${(pending ?? []).length})`}>
        <Card className="divide-y divide-line">
          {(pending ?? []).length ? pending!.map((c) => (
            <div key={c.id} className="space-y-2 px-4 py-4 text-sm">
              <p>
                <b>{c.own_name}</b> <span className="text-ink-3">({c.own_player} · {c.user_email ?? "no email"} · {c.user_phone ?? "no phone"})</span>
                {" "}says they are{" "}
                <Link href={`/admin/players/${c.target_player}`} className="font-semibold hover:underline">{c.target_name}</Link>{" "}
                <span className="text-ink-3">({c.target_player})</span>
              </p>
              <p className="text-xs text-ink-3">
                {c.target_matches} match{c.target_matches === 1 ? "" : "es"}{c.target_events ? ` · ${c.target_events}` : ""} · names {Math.round(Number(c.similarity) * 100)}% alike · asked {fmtDate(c.created_at)}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {c.phone_match && <Pill tone="brand">Same phone</Pill>}
                {c.note && <span className="text-xs text-ink-2">&ldquo;{c.note}&rdquo;</span>}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <ReasonButton fn="admin_decide_claim" args={{ p_claim: c.id, p_approve: true }} variant="primary"
                  label="Approve" prompt={`Link ${c.own_name} (${c.user_email ?? "account"}) to ${c.target_name} (${c.target_player})? Confirm you know they are the same person.`} />
                <ReasonButton fn="admin_decide_claim" args={{ p_claim: c.id, p_approve: false }} variant="secondary"
                  label="Decline" prompt="Decline this claim? The reason is shown to the player." />
              </div>
            </div>
          )) : <p className="px-4 py-5 text-sm text-ink-2">No claims waiting.</p>}
        </Card>
      </Section>

      {(done ?? []).length > 0 && (
        <Section title="Approved">
          <Card className="divide-y divide-line">
            {done!.slice(-20).reverse().map((c) => (
              <p key={c.id} className="px-4 py-2.5 text-sm text-ink-2">
                {c.user_email ?? c.own_name} → <Link href={`/admin/players/${c.target_player}`} className="font-semibold hover:underline">{c.target_name}</Link> ({c.target_player})
              </p>
            ))}
          </Card>
        </Section>
      )}
    </div>
  );
}
