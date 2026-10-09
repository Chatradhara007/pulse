import { Card, PageHeader, Pill, Section } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { GrantHostForm, ReasonButton } from "../widgets";

export const metadata = { title: "Hosts · Admin" };

export default async function HostsPage() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("host_grants").select("email, granted_at, revoked_at").order("granted_at", { ascending: false });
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
