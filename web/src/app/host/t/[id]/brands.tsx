"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { waLink } from "@/lib/food";
import { createClient } from "@/lib/supabase/client";
import { useRpc } from "@/lib/use-rpc";

export type Sponsor = {
  id: string; brand_name: string; tier: Tier; email: string | null; whatsapp: string | null; ask: string; offer: string;
  amount: number | null; logo_url: string | null; website: string | null; tagline: string;
  status: "pending" | "accepted" | "declined" | "cancelled" | "expired" | "removed"; reason: string | null; code: string;
  sort: number; created_at: string; expires_at: string | null; responded_at: string | null;
};
type DirBrand = { id: string; name: string; category: string; website: string | null; email: string | null; whatsapp: string | null; phone: string; contact_note: string; invited: boolean };
export type Tier = "title" | "partner" | "prizes" | "product" | "stall" | "media";

export const TIER_LABEL: Record<Tier, string> = {
  title: "Title sponsor", partner: "Official partner", prizes: "Prize sponsor",
  product: "Product partner", stall: "Brand stall", media: "Media partner",
};
const TIER_HINT: Record<Tier, string> = {
  title: "Name on the event, top of every page",
  partner: "Logo on the event page, a mention at prize-giving",
  prizes: "Prizes or vouchers for winners",
  product: "Balls, drinks, gear for players",
  stall: "A stall or display at the venue",
  media: "Photos, video or coverage",
};
const TIERS = Object.keys(TIER_LABEL) as Tier[];

const initials = (n: string) => n.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w[0] ?? "")).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

/**
 * Host: sponsors for one tournament. Top: who is on the event page and who hasn't
 * replied. Below: one panel with two modes, "Invite a brand" (they confirm through
 * a link) or "Add a confirmed sponsor" (deal already done, goes live at once).
 */
export function Brands({ tournament, sponsors }: {
  tournament: { id: string; name: string; dates: string; host: string; over: boolean };
  sponsors: Sponsor[];
}) {
  const { run, busy, error } = useRpc();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const [mode, setMode] = useState<"invite" | "add" | null>(null);
  const [sent, setSent] = useState<{ id: string; code: string; brand: string; whatsapp: string | null; emailed: boolean } | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // invite form (the brand can come from the directory or be typed in)
  const blankInvite = { name: "", tier: "partner" as Tier, email: "", whatsapp: "", ask: "", fromDir: null as string | null };
  const [f, setF] = useState(blankInvite);
  const [editPitch, setEditPitch] = useState(false);
  const [dir, setDir] = useState<DirBrand[]>([]);
  useEffect(() => {
    if (mode !== "invite" || f.fromDir) return;
    const t = setTimeout(async () => {
      const { data } = await createClient().rpc("search_brand_directory", { p_tournament: tournament.id, p_query: f.name });
      setDir(((data ?? []) as DirBrand[]).slice(0, 6));
    }, 250);
    return () => clearTimeout(t);
  }, [f.name, f.fromDir, mode, tournament.id, sponsors.length]);

  const defaultPitch = (brand: string, tier: Tier) =>
    `${tournament.name} (${tournament.dates}) is looking for partners, and ${brand || "your brand"} would be a great fit. ` +
    `As ${TIER_LABEL[tier].toLowerCase()} you'd get your logo on the event page seen by every player and visitor, and a mention at prize-giving.`;
  const pitch = f.ask.trim() || defaultPitch(f.name.trim(), f.tier);

  const blankAdd = { name: "", tier: "partner" as Tier, logo: "", website: "", tagline: "", offer: "", amount: "" };
  const [a, setA] = useState(blankAdd);

  const link = (x: { id: string; code: string }) => `${origin}/brand/invite/${x.id}?code=${x.code}`;
  const shareText = (x: { id: string; code: string; brand: string }) =>
    `Hi ${x.brand}! ${tournament.host} would love to have you partner with ${tournament.name} (${tournament.dates}). Here's the invite, no sign-up needed: ${link(x)}`;
  const shareHref = (x: { id: string; code: string; brand: string; whatsapp: string | null }) =>
    x.whatsapp ? waLink(x.whatsapp, shareText(x)) : `https://wa.me/?text=${encodeURIComponent(shareText(x))}`;

  const live = sponsors.filter((x) => x.status === "accepted");
  const pending = sponsors.filter((x) => x.status === "pending" && (!x.expires_at || new Date(x.expires_at) > new Date()));
  const past = sponsors.filter((x) => !live.includes(x) && !pending.includes(x) && x.status !== "removed" && x.status !== "cancelled");
  const pledged = live.reduce((t, x) => t + (x.amount ?? 0), 0);
  const open = (m: "invite" | "add") => { setMode(m); setSent(null); setAdded(null); };

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    const r = await run("host_invite_brand", {
      p_tournament: tournament.id, p_name: f.name.trim(), p_tier: f.tier,
      p_email: f.email.trim() || null, p_whatsapp: f.whatsapp.trim() || null, p_ask: pitch,
    });
    if (!r.ok) return;
    const d = r.data as { invite: string; code: string; emailed: boolean; brand: string; whatsapp: string | null };
    setSent({ id: d.invite, code: d.code, brand: d.brand, whatsapp: d.whatsapp, emailed: d.emailed });
    setF(blankInvite); setEditPitch(false); setMode(null);
  }

  async function addSponsor(e: React.FormEvent) {
    e.preventDefault();
    const r = await run("host_add_sponsor", {
      p_tournament: tournament.id, p_name: a.name.trim(), p_tier: a.tier, p_logo_url: a.logo.trim() || null, p_website: a.website.trim() || null,
      p_tagline: a.tagline, p_offer: a.offer, p_amount: a.amount ? Number(a.amount) : null,
    });
    if (!r.ok) return;
    setAdded(a.name.trim()); setA(blankAdd); setMode(null);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Sponsors</h2>
          <p className="text-sm text-ink-2">Confirmed sponsors show on the public event page.</p>
        </div>
        {!tournament.over && (
          <div className="flex gap-2">
            <Button onClick={() => open("invite")}>Invite a brand</Button>
            <Button variant="secondary" onClick={() => open("add")}>Add confirmed sponsor</Button>
          </div>
        )}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      {/* result of the last action */}
      {sent && (
        <Card className="flex flex-wrap items-center gap-3 border-brand/40 p-4">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-brand" aria-hidden>✓</span>
          {/* min width: on phones the buttons drop to their own line instead of crushing this text */}
          <div className="min-w-[12rem] flex-1">
            <p className="font-semibold">Invite ready for {sent.brand}</p>
            <p className="text-sm text-ink-2">{sent.emailed ? "Emailed. Send it on WhatsApp too so they see it sooner." : "Send it on WhatsApp or share the link."}</p>
          </div>
          <a className="inline-flex min-h-11 items-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink" href={shareHref(sent)} target="_blank" rel="noreferrer">Send on WhatsApp</a>
          <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(link(sent)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? "Copied" : "Copy link"}
          </Button>
        </Card>
      )}
      {added && <Notice tone="brand">{added} is on the event page.</Notice>}

      {/* invite panel */}
      {mode === "invite" && (
        <Card className="p-5 md:p-6">
          <form onSubmit={sendInvite} className="space-y-5">
            <PanelHead title="Invite a brand" sub="They get a link to accept with their logo. No account needed." onClose={() => setMode(null)} />
            <div className="space-y-2">
              <Label n={1}>Which brand?</Label>
              <input className={inputCls} required minLength={2} maxLength={60} value={f.name} placeholder="Search or type a brand: Decathlon, Red Bull, a local clinic"
                onChange={(e) => setF({ ...f, name: e.target.value, fromDir: null })} />
              {!f.fromDir && dir.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {dir.map((b) => (
                    <button key={b.id} type="button" disabled={b.invited}
                      onClick={() => setF({ ...f, name: b.name, email: b.email ?? "", whatsapp: b.whatsapp ?? "", fromDir: b.id })}
                      className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-ink-3 disabled:opacity-50">
                      <b className="font-semibold">{b.name}</b> <span className="text-ink-3">· {b.invited ? "invited" : b.category}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label n={2}>What are you offering them?</Label>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {TIERS.map((t) => (
                  <button type="button" key={t} onClick={() => setF({ ...f, tier: t })} aria-pressed={f.tier === t}
                    className={cx("rounded-xl border px-3 py-2.5 text-left transition", f.tier === t ? "border-brand bg-brand-soft" : "border-line hover:border-ink-3")}>
                    <span className="block text-sm font-semibold">{TIER_LABEL[t]}</span>
                    <span className="block text-xs text-ink-3">{TIER_HINT[t]}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label n={3}>How do we reach them?</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                <input className={inputCls} type="email" value={f.email} placeholder="Email: marketing@brand.com" aria-label="Email"
                  onChange={(e) => setF({ ...f, email: e.target.value })} />
                <input className={inputCls} type="tel" value={f.whatsapp} placeholder="WhatsApp: 98765 43210" aria-label="WhatsApp"
                  onChange={(e) => setF({ ...f, whatsapp: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label n={4}>Message</Label>
                <button type="button" className="text-sm font-semibold text-brand hover:underline"
                  onClick={() => { if (!editPitch && !f.ask) setF({ ...f, ask: pitch }); setEditPitch((x) => !x); }}>
                  {editPitch ? "Done" : "Edit"}
                </button>
              </div>
              {editPitch ? (
                <textarea className={cx(inputCls, "min-h-28")} maxLength={600} value={f.ask} autoFocus
                  onChange={(e) => setF({ ...f, ask: e.target.value })} />
              ) : <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">{pitch}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <Button type="submit" disabled={!!busy || f.name.trim().length < 2 || (!f.email.trim() && !f.whatsapp.trim())}>
                {busy ? "Sending…" : "Send invite"}
              </Button>
              {!f.email.trim() && !f.whatsapp.trim() && <span className="text-sm text-ink-3">Add an email or WhatsApp number to send.</span>}
            </div>
          </form>
        </Card>
      )}

      {/* add a sponsor who already said yes */}
      {mode === "add" && (
        <Card className="p-5 md:p-6">
          <form onSubmit={addSponsor} className="space-y-4">
            <PanelHead title="Add a confirmed sponsor" sub="For a deal already agreed. It goes on the event page straight away." onClose={() => setMode(null)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Brand"><input className={inputCls} required minLength={2} maxLength={60} value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} /></Field>
              <Field label="Sponsor type">
                <select className={inputCls} value={a.tier} onChange={(e) => setA({ ...a, tier: e.target.value as Tier })}>
                  {TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
                </select>
              </Field>
              <Field label="Logo image link"><input className={inputCls} value={a.logo} placeholder="https://…/logo.png" onChange={(e) => setA({ ...a, logo: e.target.value })} /></Field>
              <Field label="Website"><input className={inputCls} value={a.website} placeholder="brand.com" onChange={(e) => setA({ ...a, website: e.target.value })} /></Field>
            </div>
            <Field label="Line under their logo"><input className={inputCls} maxLength={80} value={a.tagline} placeholder="Official ball partner" onChange={(e) => setA({ ...a, tagline: e.target.value })} /></Field>
            <div className="rounded-xl border border-dashed border-line p-4">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-ink-3">Only you see this</p>
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <Field label="What they're giving"><input className={inputCls} maxLength={600} value={a.offer} placeholder="20 dozen balls, winners' vouchers" onChange={(e) => setA({ ...a, offer: e.target.value })} /></Field>
                <Field label="Amount (₹)"><input className={inputCls} inputMode="numeric" value={a.amount} onChange={(e) => setA({ ...a, amount: e.target.value.replace(/\D/g, "") })} /></Field>
              </div>
            </div>
            <div className="flex gap-2 border-t border-line pt-4">
              <Button type="submit" disabled={!!busy}>{busy ? "Adding…" : "Add to event page"}</Button>
              <Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Num label="On the event page" value={live.length} />
        <Num label="Awaiting reply" value={pending.length} />
        <Num label="Pledged · private" value={pledged ? `₹${pledged.toLocaleString("en-IN")}` : "–"} />
      </div>

      <Card className="divide-y divide-line">
        <p className="px-5 py-3 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">On the event page</p>
        {live.length ? live.map((x) => (
          <div key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <Logo s={x} />
            <div className="min-w-0 flex-[1_1_220px]">
              <p className="font-bold">{x.brand_name} <span className="ml-1 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{TIER_LABEL[x.tier]}</span></p>
              <p className="text-sm text-ink-2">{[x.tagline, x.website?.replace(/^https?:\/\//, "")].filter(Boolean).join(" · ") || "No tagline or website"}</p>
              {(x.offer || x.amount) && <p className="mt-0.5 text-xs text-ink-3">Private: {[x.offer, x.amount ? `₹${x.amount.toLocaleString("en-IN")}` : null].filter(Boolean).join(" · ")}</p>}
            </div>
            {!tournament.over && (
              <Button variant="ghost" disabled={!!busy} onClick={() => {
                if (window.confirm(`Take ${x.brand_name} off the event page?`)) void run("host_set_sponsor", { p_sponsor: x.id, p_action: "remove" });
              }}>Remove</Button>
            )}
          </div>
        )) : <p className="px-5 py-5 text-sm text-ink-2">No sponsors yet.</p>}
      </Card>

      {!!pending.length && (
        <Card className="divide-y divide-line">
          <p className="px-5 py-3 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Awaiting reply</p>
          {pending.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Logo s={x} />
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="font-bold">{x.brand_name} <span className="ml-1 text-xs font-semibold text-ink-3">{TIER_LABEL[x.tier]}</span></p>
                <p className="text-sm text-ink-2">
                  {[x.email, x.whatsapp].filter(Boolean).join(" · ") || "Link only"}
                  {x.expires_at && ` · expires ${new Date(x.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`}
                </p>
              </div>
              <a className="inline-flex min-h-11 items-center rounded-[10px] border border-line px-4 text-[15px] font-semibold hover:bg-surface-2"
                href={shareHref({ id: x.id, code: x.code, brand: x.brand_name, whatsapp: x.whatsapp })} target="_blank" rel="noreferrer">Remind on WhatsApp</a>
              <Button variant="ghost" disabled={!!busy} onClick={() => void run("host_set_sponsor", { p_sponsor: x.id, p_action: "cancel" })}>Cancel</Button>
            </div>
          ))}
        </Card>
      )}

      {!!past.length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-2">Declined or expired ({past.length})</summary>
          <ul className="mt-2 space-y-1 text-ink-2">
            {past.map((x) => (
              <li key={x.id}><b className="text-ink">{x.brand_name}</b> · {x.status === "declined" ? `declined${x.reason ? `: “${x.reason}”` : ""}` : "no reply in time"}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function PanelHead({ title, sub, onClose }: { title: string; sub: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="text-[17px] font-bold">{title}</h3>
        <p className="text-sm text-ink-2">{sub}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink">✕</button>
    </div>
  );
}

function Label({ n, children }: { n: number; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm font-semibold">
      <span className="score grid h-6 w-6 place-items-center rounded-full bg-surface-2 text-sm font-bold">{n}</span>{children}
    </p>
  );
}

function Num({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[13px] text-ink-2">{label}</p>
      <p className="score text-3xl font-bold leading-tight">{value}</p>
    </Card>
  );
}

function Logo({ s }: { s: Pick<Sponsor, "logo_url" | "brand_name"> }) {
  return s.logo_url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={s.logo_url} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-line bg-white object-contain p-1" />
    : <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-surface-2 font-bold text-ink-2">{initials(s.brand_name)}</span>;
}

/** Public strip on the tournament page. */
export function SupportedBy({ sponsors }: { sponsors: Pick<Sponsor, "id" | "brand_name" | "tier" | "logo_url" | "website" | "tagline">[] }) {
  if (!sponsors.length) return null;
  const title = sponsors.filter((s) => s.tier === "title");
  const rest = sponsors.filter((s) => s.tier !== "title");
  const Item = ({ s, big }: { s: (typeof sponsors)[number]; big?: boolean }) => {
    const body = (
      <span className={cx("flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5", big && "px-4 py-3")}>
        <Logo s={s} />
        <span className="min-w-0">
          <span className={cx("block truncate font-bold", big && "text-lg")}>{s.brand_name}</span>
          <span className="block truncate text-xs text-ink-3">{s.tagline || TIER_LABEL[s.tier]}</span>
        </span>
      </span>
    );
    return s.website ? <a href={s.website} target="_blank" rel="noreferrer sponsored" className="block hover:opacity-90">{body}</a> : body;
  };
  return (
    <section className="space-y-3">
      <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Supported by</h2>
      {!!title.length && <div className="grid gap-3 sm:grid-cols-2">{title.map((s) => <Item key={s.id} s={s} big />)}</div>}
      {!!rest.length && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{rest.map((s) => <Item key={s.id} s={s} />)}</div>}
      
    </section>
  );
}
