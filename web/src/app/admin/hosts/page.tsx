import { Card, PageHeader, Pill, Section } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { GrantHostForm, ReasonButton } from "../widgets";

export const metadata = { title: "Hosts · Admin" };

export default async function HostsPage() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const [{ data }, { data: subs }, { data: pending }, { data: issues }] = await Promise.all([
    supabase.from("host_grants").select("email, granted_at, revoked_at").order("granted_at", { ascending: false }),
    supabase.from("host_subscriptions").select("id, email, plan_code, amount_inr, starts_at, ends_at, tournament_quota, payment_id, revoked_at")
      .order("created_at", { ascending: false }).limit(200),
    supabase.from("host_applications").select("id, email, plan_code, amount_inr, full_name, phone, club, city, gstin, created_at, payment_link_id")
      .eq("status", "pending").order("created_at", { ascending: false }).limit(100),
    supabase.from("payment_issues").select("id, application_id, payment_id, problem, created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  const active = (data ?? []).filter((h) => !h.revoked_at);
  const revoked = (data ?? []).filter((h) => h.revoked_at);

  return (
    <div className="space-y-7">
      <PageHeader title="Hosts" sub="Only you can give someone host access, to a specific Gmail address. It applies whether or not they've signed in yet." />
      <Card className="p-5"><GrantHostForm /></Card>
      <Section title={`Active hosts (${active.length})`}>
        <Card className="divide-y divide-line">
          {active.length ? active.map((h) => (
            <div key={h.email} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="font-semibold">{h.email}</p>
                <p className="text-xs text-ink-3">since {fmtDate(h.granted_at)}</p>
              </div>
              <ReasonButton fn="revoke_host" args={{ p_email: h.email }} label="Revoke" variant="ghost"
                prompt={`Revoke host access for ${h.email}? Their tournaments stay; they can no longer manage them.`} />
            </div>
          )) : <p className="px-4 py-5 text-sm text-ink-2">No hosts yet.</p>}
        </Card>
      </Section>
      <Section title={`Paid plans (${(subs ?? []).length})`}>
        <Card className="divide-y divide-line">
          {(subs ?? []).length ? (subs ?? []).map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{s.email} <span className="font-normal text-ink-2">· {s.plan_code} · ₹{s.amount_inr}</span></p>
                <p className="text-xs text-ink-3">
                  {fmtDate(s.starts_at)} → {s.ends_at ? fmtDate(s.ends_at) : "no end date"} · {s.tournament_quota ?? "unlimited"} tournaments · {s.payment_id}
                </p>
              </div>
              {s.revoked_at ? <Pill>revoked {fmtDate(s.revoked_at)}</Pill>
                : <ReasonButton fn="revoke_host_subscription" args={{ p_subscription: s.id }} label="Revoke" variant="ghost"
                    prompt={`Revoke the ${s.plan_code} plan for ${s.email}? It stops at once, including any tournament still running under it. Refund in Razorpay separately.`} />}
            </div>
          )) : <p className="px-4 py-5 text-sm text-ink-2">No paid plans yet.</p>}
        </Card>
      </Section>
      {(issues ?? []).length > 0 && (
        <Section title={`Payment problems (${(issues ?? []).length})`}>
          <Card className="divide-y divide-line">
            {(issues ?? []).map((i) => (
              <div key={i.id} className="space-y-1 px-4 py-3">
                <p className="text-sm font-semibold text-danger">{i.problem}</p>
                <p className="text-xs text-ink-3">{fmtDate(i.created_at)} · payment {i.payment_id || "—"} · checkout {i.application_id ?? "unknown"}</p>
              </div>
            ))}
          </Card>
        </Section>
      )}
      {(pending ?? []).length > 0 && (
        <Section title={`Checkouts not paid yet (${(pending ?? []).length})`}>
          <Card className="divide-y divide-line">
            {(pending ?? []).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{a.full_name} <span className="font-normal text-ink-2">· {a.email} · {a.plan_code} · ₹{a.amount_inr}</span></p>
                  <p className="text-xs text-ink-3">
                    {a.club}, {a.city} · {a.phone}{a.gstin ? ` · GSTIN ${a.gstin}` : ""} · {fmtDate(a.created_at)}{a.payment_link_id ? ` · link ${a.payment_link_id}` : " · no payment link"}
                  </p>
                </div>
                <ReasonButton fn="admin_mark_host_paid" args={{ p_application: a.id }} label="Mark paid"
                  prompt={`Mark ₹${a.amount_inr} as received from ${a.email} and switch on their ${a.plan_code} plan? Only do this after checking the money arrived.`} />
              </div>
            ))}
          </Card>
        </Section>
      )}
      {revoked.length > 0 && (
        <Section title="Revoked">
          <Card className="divide-y divide-line">
            {revoked.map((h) => (
              <div key={h.email} className="flex items-center justify-between px-4 py-3 text-sm">
                <span>{h.email}</span><Pill>revoked {fmtDate(h.revoked_at)}</Pill>
              </div>
            ))}
          </Card>
        </Section>
      )}
    </div>
  );
}
