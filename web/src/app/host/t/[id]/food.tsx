"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { rupees, waLink } from "@/lib/food";
import { createClient } from "@/lib/supabase/client";
import { useRpc } from "@/lib/use-rpc";

export type HostInvite = {
  id: string; partner_id: string | null; email: string | null; place_name: string; whatsapp: string | null; note: string; code: string;
  status: "pending" | "accepted" | "declined" | "cancelled" | "expired"; reason: string | null; stall_id: string | null;
  created_at: string; expires_at: string; reminded_at: string | null;
};
export type HostStall = {
  id: string; name: string; partner_id: string | null; accepting: boolean; paused_by_host: boolean; removed_at: string | null;
  orders: number; open: number; sales: number; items: number;
};
type Found = { id: string; name: string; area: string; cuisines: string[]; events: number; orders: number; items: number };
type Place = { id: string; name: string; category: string; area: string; rating: number | null; reviews: number | null; has_email: boolean; has_phone: boolean; maps_url: string | null; invited: boolean };

const TONE = {
  live: "bg-brand-soft text-brand", accepted: "bg-lv-beg-soft text-lv-beg", pending: "bg-lv-med-soft text-lv-med",
  muted: "bg-surface-2 text-ink-2",
} as const;

function hoursLeft(iso: string) {
  const h = Math.floor((new Date(iso).getTime() - Date.now()) / 3600e3);
  return h < 1 ? "less than an hour" : h === 1 ? "1 hour" : `${h} hours`;
}
const initials = (n: string) => n.split(/\s+/).filter((w) => /[A-Za-z]/.test(w[0] ?? "")).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

/** Host: invite food places to the event, watch who's coming, pause in an emergency. */
export function FoodPartners({ tournament, invites, stalls }: {
  tournament: { id: string; name: string; dates: string; host: string; over: boolean };
  invites: HostInvite[]; stalls: HostStall[];
}) {
  const { run, busy, error } = useRpc();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const [flash, setFlash] = useState<string | null>(null);

  const stallById = new Map(stalls.map((s) => [s.id, s]));
  const active = stalls.filter((s) => !s.removed_at);
  const linked = new Set(invites.map((i) => i.stall_id).filter(Boolean));
  const manual = active.filter((s) => !linked.has(s.id));          // stalls from before invites existed
  const now = Date.now();
  const isPending = (i: HostInvite) => i.status === "pending" && new Date(i.expires_at).getTime() > now;
  const waiting = invites.filter(isPending).length;
  const orders = active.reduce((a, s) => a + s.orders, 0);
  const sales = active.reduce((a, s) => a + s.sales, 0);
  const paused = active.some((s) => s.paused_by_host);
  const invitedPartners = new Set(invites.filter((i) => i.partner_id && (isPending(i) || i.status === "accepted")).map((i) => i.partner_id!));
  const link = (i: HostInvite) => `${origin}/partner/invite/${i.id}?code=${i.code}`;
  const shareText = (i: HostInvite) =>
    `${tournament.host} invites ${i.place_name} to set up a food stall at ${tournament.name} (${tournament.dates}). See the invite and reply here: ${link(i)}`;
  const menuUrl = `${origin}/tournaments/${tournament.id}/food`;

  // newest first; finished-with invites sink
  const rank = (i: HostInvite) => (i.status === "accepted" ? 0 : isPending(i) ? 1 : i.status === "declined" ? 2 : 3);
  const list = [...invites].sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at));

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-xl font-bold">Food &amp; drinks</h2>
        <p className="max-w-2xl text-[15px] text-ink-2">
          Invite food places to set up a stall. They bring their own menu, take orders on their phone and get paid directly. You only choose who comes.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-ink-2">Stalls confirmed</p><p className="score text-3xl font-bold">{active.length}</p></Card>
        <Card className="p-4"><p className="text-xs text-ink-2">Waiting for a reply</p><p className="score text-3xl font-bold text-lv-med">{waiting}</p></Card>
        <Card className="p-4"><p className="text-xs text-ink-2">Orders so far</p><p className="score text-3xl font-bold">{orders}</p></Card>
        <Card className="p-4"><p className="text-xs text-ink-2">Food sales</p><p className="score text-3xl font-bold">{rupees(sales)}</p></Card>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}
      {flash && <Notice tone="brand">{flash}</Notice>}

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_540px] space-y-5">
          <Card className="p-5">
            <h3 className="mb-2 text-[17px] font-bold">Stalls at this event</h3>
            {!list.length && !manual.length && (
              <p className="py-4 text-sm text-ink-2">No one invited yet. Search for a food place below, or invite one by email.</p>
            )}
            <div className="divide-y divide-line">
              {list.map((i) => {
                const s = i.stall_id ? stallById.get(i.stall_id) : undefined;
                const removed = !!s?.removed_at;
                const pending = isPending(i);
                const state = i.status === "accepted"
                  ? removed ? { label: "Removed", tone: TONE.muted } : s?.accepting ? { label: "Live", tone: TONE.live } : { label: "Accepted", tone: TONE.accepted }
                  : pending ? { label: "Invited", tone: TONE.pending }
                  : { label: i.status === "pending" || i.status === "expired" ? "Expired" : i.status === "declined" ? "Declined" : "Cancelled", tone: TONE.muted };
                const sub = i.status === "accepted" && s && !removed
                  ? `${s.items} items · ${s.orders} orders · ${rupees(s.sales)}${s.accepting ? "" : s.paused_by_host ? " · paused by you" : " · opens when they switch it on"}`
                  : pending ? `Invited${i.email ? ` at ${i.email}` : ""} · ${hoursLeft(i.expires_at)} left to reply`
                  : i.status === "declined" ? (i.reason ? `“${i.reason}”` : "Can't make it")
                  : i.status === "accepted" ? "Removed from this event"
                  : i.status === "cancelled" ? "You cancelled this invite" : "No reply in time";
                return (
                  <div key={i.id} className="flex flex-wrap items-center gap-3 py-3.5">
                    <span aria-hidden className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-xl font-bold", state.tone)}>{initials(i.place_name)}</span>
                    <div className="min-w-0 flex-[1_1_220px] space-y-0.5">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-bold">{i.place_name}</span>
                        <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-bold", state.tone)}>{state.label}</span>
                      </p>
                      <p className="text-sm text-ink-2">{sub}</p>
                    </div>
                    {!tournament.over && (
                      <div className="flex flex-wrap gap-2">
                        {pending && (
                          <>
                            <a className="inline-flex min-h-11 items-center rounded-[10px] border border-line px-4 text-[15px] font-semibold hover:bg-surface-2"
                              href={i.whatsapp ? waLink(i.whatsapp, shareText(i)) : `https://wa.me/?text=${encodeURIComponent(shareText(i))}`}
                              target="_blank" rel="noreferrer">WhatsApp</a>
                            {i.email && (
                              <Button variant="secondary" disabled={!!busy || (!!i.reminded_at && Date.now() - new Date(i.reminded_at).getTime() < 6 * 3600e3)}
                                onClick={async () => { const r = await run("host_remind_food_invite", { p_invite: i.id }); if (r.ok) setFlash(`Reminder emailed to ${i.place_name}.`); }}>
                                {i.reminded_at && Date.now() - new Date(i.reminded_at).getTime() < 6 * 3600e3 ? "Reminder sent" : "Email reminder"}
                              </Button>
                            )}
                            <Button variant="ghost" className="text-danger hover:bg-danger-soft" disabled={!!busy}
                              onClick={() => { if (window.confirm(`Cancel the invite to ${i.place_name}?`)) void run("host_cancel_food_invite", { p_invite: i.id }); }}>Cancel invite</Button>
                          </>
                        )}
                        {i.status === "accepted" && s && !removed && (
                          <Button variant="secondary" disabled={!!busy}
                            onClick={() => { if (window.confirm(`Remove ${s.name} from this event? Players won't see their menu any more.`)) void run("host_remove_food_stall", { p_stall: s.id }); }}>Remove</Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {manual.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-3 py-3.5">
                  <span aria-hidden className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-xl font-bold", s.accepting ? TONE.live : TONE.accepted)}>{initials(s.name)}</span>
                  <div className="min-w-0 flex-[1_1_220px]">
                    <p className="font-bold">{s.name}</p>
                    <p className="text-sm text-ink-2">Added before invites · {s.orders} orders · {rupees(s.sales)}</p>
                  </div>
                  {!tournament.over && (
                    <Button variant="secondary" disabled={!!busy}
                      onClick={() => { if (window.confirm(`Remove ${s.name} from this event?`)) void run("host_remove_food_stall", { p_stall: s.id }); }}>Remove</Button>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {!tournament.over && (
            <InvitePanel tournamentId={tournament.id} invited={invitedPartners}
              onSent={(msg) => setFlash(msg)} shareFor={(i) => ({ text: shareText(i), wa: i.whatsapp })} />
          )}
        </div>

        <aside className="min-w-0 flex-[1_1_280px] space-y-4">
          <Card className="space-y-3 p-5">
            <h3 className="font-bold">Menu link for players</h3>
            <p className="text-sm text-ink-2">One link and QR for every stall at the event. Print it for courts and seating.</p>
            <p className="truncate rounded-lg bg-surface-2 px-3 py-2 text-sm">{menuUrl}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(menuUrl).then(() => setFlash("Menu link copied.")).catch(() => {}); }}>Copy link</Button>
              <a className="inline-flex min-h-11 items-center rounded-[10px] border border-line px-4 text-[15px] font-semibold hover:bg-surface-2"
                href={`https://api.qrserver.com/v1/create-qr-code/?size=800x800&margin=16&data=${encodeURIComponent(menuUrl)}`} target="_blank" rel="noreferrer">QR code</a>
            </div>
          </Card>
          {!tournament.over && active.length > 0 && (
            <Card className="space-y-3 border-danger/30 p-5">
              <h3 className="font-bold">Emergency</h3>
              <p className="text-sm text-ink-2">Stops new food orders at every stall, for rain breaks or closing time. Orders already placed carry on.</p>
              <Button variant="secondary" className={cx("w-full", paused ? "text-brand" : "text-danger")} disabled={!!busy}
                onClick={async () => {
                  const r = await run("host_pause_food", { p_tournament: tournament.id, p_paused: !paused });
                  if (r.ok) setFlash(paused ? "Food orders reopened." : "Food orders paused at every stall.");
                }}>{paused ? "Resume food orders" : "Pause all food orders"}</Button>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

function InvitePanel({ tournamentId, invited, onSent, shareFor }: {
  tournamentId: string; invited: Set<string>; onSent: (msg: string) => void;
  shareFor: (i: HostInvite) => { text: string; wa: string | null };
}) {
  const { run, busy, error } = useRpc();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [placeInvited, setPlaceInvited] = useState<Set<string>>(new Set());
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", email: "", whatsapp: "", note: "" });
  const [sent, setSent] = useState<HostInvite | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const my = ++seq.current;
    const t = setTimeout(async () => {
      const sb = createClient();
      const [{ data, error }, dir] = await Promise.all([
        sb.rpc("search_food_partners", { p_query: q }),
        sb.rpc("search_food_places", { p_tournament: tournamentId, p_query: q }),
      ]);
      if (my !== seq.current) return;
      if (error) { setSearchErr(error.message); return; }
      setSearchErr(null);
      setFound((data ?? []) as Found[]);
      setPlaces(dir.error ? [] : ((dir.data ?? []) as Place[]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, tournamentId]);

  return (
    <Card className="space-y-4 p-5">
      <div className="space-y-1">
        <h3 className="text-[17px] font-bold">Invite a food partner</h3>
        <p className="text-sm text-ink-2">Food places already on PULSE. Their menu and payments are set up, so they can say yes in one tap.</p>
      </div>
      <Field label="Search by name, area or cuisine">
        <input className={inputCls} value={q} placeholder="e.g. chai, Jubilee Hills, juices" onChange={(e) => setQ(e.target.value)} />
      </Field>
      {searchErr && <Notice tone="danger">{searchErr}</Notice>}
      <div className="space-y-2">
        {found?.map((p) => {
          const already = invited.has(p.id);
          return (
            <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-3">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-lv-pro-soft font-bold text-lv-pro">{initials(p.name)}</span>
              <div className="min-w-0 flex-[1_1_200px]">
                <p className="font-bold">{p.name}</p>
                <p className="text-sm text-ink-2">{[p.cuisines.join(", "), p.area].filter(Boolean).join(" · ") || `${p.items} items on the menu`}</p>
              </div>
              <span className="text-sm text-ink-2">{p.events ? `${p.events} event${p.events > 1 ? "s" : ""} · ${p.orders} orders` : "New on PULSE"}</span>
              <Button variant={already ? "secondary" : "primary"} disabled={already || !!busy}
                onClick={async () => {
                  const r = await run("host_invite_food_partner", { p_tournament: tournamentId, p_partner: p.id });
                  if (r.ok) onSent(`Invite sent to ${p.name}. They have 48 hours to reply.`);
                }}>{already ? "Invited" : "Invite"}</Button>
            </div>
          );
        })}
        {found && !found.length && (
          <p className="text-sm text-ink-2">{q ? `No food partner matches “${q}”.` : "No food places on PULSE yet. Invite the first one by email below."}</p>
        )}
      </div>

      {sent && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 px-4 py-3 text-sm">
          <span className="flex-1">Also send it on WhatsApp so {sent.place_name} sees it sooner.</span>
          <a className="inline-flex min-h-11 items-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink"
            href={(() => { const s = shareFor(sent); return s.wa ? waLink(s.wa, s.text) : `https://wa.me/?text=${encodeURIComponent(s.text)}`; })()}
            target="_blank" rel="noreferrer">Send on WhatsApp</a>
        </div>
      )}

      {places && (
        <div className="space-y-2 border-t border-line pt-4">
          <div>
            <h4 className="font-semibold">Places nearby, not on PULSE yet</h4>
            <p className="text-sm text-ink-2">From your directory. The invite goes by email when we have one; send it on WhatsApp too. They join when the owner accepts and adds a menu.</p>
          </div>
          {!places.length && <p className="text-sm text-ink-3">{q ? `No nearby place matches “${q}”.` : "The directory is empty. It fills in when the latest database update is applied."}</p>}
          {places.map((p) => {
            const already = p.invited || placeInvited.has(p.id);
            return (
              <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line px-4 py-3">
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-2 font-bold text-ink-2">{initials(p.name)}</span>
                <div className="min-w-0 flex-[1_1_200px]">
                  <p className="font-bold">{p.name}</p>
                  <p className="text-sm text-ink-2">
                    {[p.category, p.area, p.rating ? `★ ${Number(p.rating).toFixed(1)}${p.reviews ? ` (${p.reviews.toLocaleString("en-IN")})` : ""}` : null].filter(Boolean).join(" · ")}
                    {p.maps_url && <> · <a href={p.maps_url} target="_blank" rel="noreferrer" className="text-brand">Map</a></>}
                  </p>
                </div>
                <span className="text-xs text-ink-3">{[p.has_email && "Email", p.has_phone && "WhatsApp"].filter(Boolean).join(" + ")}</span>
                <Button variant={already ? "secondary" : "primary"} disabled={already || !!busy}
                  onClick={async () => {
                    const r = await run("host_invite_food_place", { p_tournament: tournamentId, p_place: p.id, p_note: f.note });
                    if (!r.ok) return;
                    const d = r.data as { invite: string; code: string; emailed: boolean; place: string; whatsapp: string | null };
                    setPlaceInvited((s) => new Set(s).add(p.id));
                    setSent({ id: d.invite, code: d.code, place_name: d.place, whatsapp: d.whatsapp } as HostInvite);
                    onSent(d.emailed ? `Invite emailed to ${d.place}. Send it on WhatsApp too.` : `Invite ready for ${d.place}. Send it on WhatsApp below.`);
                  }}>{already ? "Invited" : "Invite"}</Button>
              </div>
            );
          })}
        </div>
      )}

      <form className="space-y-3 border-t border-line pt-4" onSubmit={async (e) => {
        e.preventDefault();
        const r = await run("host_invite_food_partner", {
          p_tournament: tournamentId, p_partner: null, p_email: f.email, p_name: f.name, p_whatsapp: f.whatsapp || null, p_note: f.note,
        });
        if (!r.ok) return;
        const d = r.data as { invite: string; code: string; emailed: boolean; place: string; whatsapp: string | null };
        setSent({ id: d.invite, code: d.code, place_name: d.place, whatsapp: d.whatsapp } as HostInvite);
        setF({ name: "", email: "", whatsapp: "", note: f.note });
        onSent(`Invite emailed to ${d.place}. They have 48 hours to reply.`);
      }}>
        <h4 className="font-semibold">Not on PULSE yet? Invite them by email</h4>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Food place"><input className={inputCls} required minLength={2} value={f.name} placeholder="e.g. Hyderabad Juice Co." onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Email"><input className={inputCls} type="email" required value={f.email} placeholder="owner@example.com" onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="WhatsApp (optional)"><input className={inputCls} type="tel" value={f.whatsapp} placeholder="98765 43210" onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></Field>
        </div>
        <Field label="Note for them (optional)" hint="Stall space, fee, power, timings: whatever helps them decide.">
          <textarea className={cx(inputCls, "min-h-20")} maxLength={400} value={f.note}
            placeholder="Stall space by Court 1 with a table and power. No stall fee."
            onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!!busy}>{busy ? "Sending…" : "Send invite"}</Button>
          <span className="text-sm text-ink-3">We&apos;ll email you when they reply.</span>
        </div>
      </form>
    </Card>
  );
}
