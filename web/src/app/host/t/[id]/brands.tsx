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

/** Host: invite brands to sponsor or partner, and manage who shows on the public page. */
export function Brands({ tournament, sponsors }: {
  tournament: { id: string; name: string; dates: string; host: string; over: boolean };
  sponsors: Sponsor[];
}) {
  const { run, busy, error } = useRpc();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const [flash, setFlash] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: string; code: string; brand: string; whatsapp: string | null } | null>(null);
  const [f, setF] = useState({ name: "", tier: "partner" as Tier, email: "", whatsapp: "", ask: "" });
  const [add, setAdd] = useState({ open: false, name: "", tier: "partner" as Tier, logo: "", website: "", tagline: "", offer: "", amount: "" });

  const [dir, setDir] = useState<DirBrand[]>([]);
  const [dirQ, setDirQ] = useState("");
  useEffect(() => {
    const t = setTimeout(async () => {
      const { data } = await createClient().rpc("search_brand_directory", { p_tournament: tournament.id, p_query: dirQ });
      setDir((data ?? []) as DirBrand[]);
    }, 250);
    return () => clearTimeout(t);
  }, [dirQ, tournament.id, sponsors.length]);
  const defaultPitch = (brand: string) =>
    `${tournament.name} (${tournament.dates}) is looking for partners, and ${brand} would be a great fit. ` +
    `As ${TIER_LABEL[f.tier].toLowerCase()} you'd get your logo on the event page seen by every player and visitor, and a mention at prize-giving. ` +
    `Please pass this to your marketing or sponsorships team.`;
  const inviteDir = async (b: DirBrand) => {
    const r = await run("host_invite_brand", {
      p_tournament: tournament.id, p_name: b.name, p_tier: f.tier, p_email: b.email, p_whatsapp: b.whatsapp,
      p_ask: f.ask.trim() || defaultPitch(b.name),
    });
    if (!r.ok) return;
    const d = r.data as { invite: string; code: string; emailed: boolean; brand: string; whatsapp: string | null };
    setSent({ id: d.invite, code: d.code, brand: d.brand, whatsapp: d.whatsapp });
    setDir((x) => x.map((y) => (y.id === b.id ? { ...y, invited: true } : y)));
    setFlash(d.emailed ? `Invite emailed to ${d.brand}${d.whatsapp ? ". You can also send it on WhatsApp" : ""}.` : `${d.brand} has no email, so send the invite on WhatsApp.`);
  };

  const link = (s: { id: string; code: string }) => `${origin}/brand/invite/${s.id}?code=${s.code}`;
  const shareText = (s: { id: string; code: string; brand: string }) =>
    `Hi ${s.brand}! ${tournament.host} would love to have you partner with ${tournament.name} (${tournament.dates}). Here's the invite, no sign-up needed: ${link(s)}`;
  const shareHref = (s: { id: string; code: string; brand: string; whatsapp: string | null }) =>
    s.whatsapp ? waLink(s.whatsapp, shareText(s)) : `https://wa.me/?text=${encodeURIComponent(shareText(s))}`;

  const live = sponsors.filter((s) => s.status === "accepted");
  const pending = sponsors.filter((s) => s.status === "pending" && (!s.expires_at || new Date(s.expires_at) > new Date()));
  const past = sponsors.filter((s) => !live.includes(s) && !pending.includes(s) && s.status !== "removed" && s.status !== "cancelled");
  const pledged = live.reduce((a, s) => a + (s.amount ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Brands & sponsors</h2>
          <p className="text-sm text-ink-2">Invite brands to sponsor or partner with {tournament.name}. Brands who say yes show on the public event page under &ldquo;Supported by&rdquo;.</p>
        </div>
      </div>
      {flash && <Notice tone="brand">{flash}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="grid grid-cols-3 gap-3">
        <Num label="On board" value={live.length} />
        <Num label="Waiting for a reply" value={pending.length} />
        <Num label="Pledged (private)" value={pledged ? `₹${pledged.toLocaleString("en-IN")}` : "–"} />
      </div>

      {/* on board */}
      <Card className="divide-y divide-line">
        <p className="px-5 py-3 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">On the event page</p>
        {live.length ? live.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <Logo s={s} />
            <div className="min-w-0 flex-[1_1_220px]">
              <p className="font-bold">{s.brand_name} <span className="ml-1 text-xs font-semibold text-brand">{TIER_LABEL[s.tier]}</span></p>
              <p className="text-sm text-ink-2">{[s.tagline, s.website?.replace(/^https?:\/\//, "")].filter(Boolean).join(" · ") || "No tagline or website"}</p>
              {(s.offer || s.amount) && <p className="mt-0.5 text-xs text-ink-3">Private: {[s.offer, s.amount ? `₹${s.amount.toLocaleString("en-IN")}` : null].filter(Boolean).join(" · ")}</p>}
            </div>
            {!tournament.over && (
              <Button variant="ghost" disabled={!!busy} onClick={() => {
                if (window.confirm(`Take ${s.brand_name} off the event page?`)) void run("host_set_sponsor", { p_sponsor: s.id, p_action: "remove" });
              }}>Remove</Button>
            )}
          </div>
        )) : <p className="px-5 py-4 text-sm text-ink-2">No brands yet. Invite one below, or add a sponsor you&apos;ve already agreed with.</p>}
      </Card>

      {/* waiting */}
      {!!pending.length && (
        <Card className="divide-y divide-line">
          <p className="px-5 py-3 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Waiting for a reply</p>
          {pending.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Logo s={s} />
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="font-bold">{s.brand_name} <span className="ml-1 text-xs font-semibold text-ink-3">{TIER_LABEL[s.tier]}</span></p>
                <p className="text-sm text-ink-2">
                  Invited{s.email ? ` at ${s.email}` : ""}{s.whatsapp ? `${s.email ? " ·" : ""} WhatsApp ${s.whatsapp}` : ""}
                  {s.expires_at && ` · until ${new Date(s.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`}
                </p>
              </div>
              <a className="inline-flex min-h-11 items-center rounded-[10px] border border-line px-4 text-[15px] font-semibold hover:bg-surface-2"
                href={shareHref({ id: s.id, code: s.code, brand: s.brand_name, whatsapp: s.whatsapp })} target="_blank" rel="noreferrer">WhatsApp</a>
              <Button variant="ghost" disabled={!!busy} onClick={() => void run("host_set_sponsor", { p_sponsor: s.id, p_action: "cancel" })}>Cancel invite</Button>
            </div>
          ))}
        </Card>
      )}

      {!tournament.over && (
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-[17px] font-bold">Find a brand</h3>
              <p className="text-sm text-ink-2">Search the brand directory and tap Invite: we email them the invite as <b className="text-ink">{TIER_LABEL[f.tier]}</b>{f.ask.trim() ? " with your pitch" : " with a ready-made pitch"}. Change both in the form below.</p>
            </div>
            <input className={cx(inputCls, "max-w-72")} placeholder="Search: Decathlon, drinks, nutrition" value={dirQ} onChange={(e) => setDirQ(e.target.value)} />
          </div>
          {sent && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 px-4 py-3 text-sm">
              <span className="flex-1">{sent.whatsapp ? `Send the invite to ${sent.brand} on WhatsApp too.` : `Share the invite to ${sent.brand} on WhatsApp.`}</span>
              <a className="inline-flex min-h-11 items-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink" href={shareHref(sent)} target="_blank" rel="noreferrer">Send on WhatsApp</a>
            </div>
          )}
          <div className="divide-y divide-line rounded-xl border border-line">
            {dir.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-2 font-bold text-ink-2">{initials(b.name)}</span>
                <div className="min-w-0 flex-[1_1_240px]">
                  <p className="font-bold">{b.name} <span className="text-sm font-normal text-ink-3">· {b.category}</span></p>
                  <p className="text-sm text-ink-2">{[b.email, b.phone].filter(Boolean).join(" · ")}</p>
                  {b.contact_note && <p className="text-xs text-ink-3">{b.contact_note}</p>}
                </div>
                <span className="text-xs text-ink-3">{[b.email && "Email", b.whatsapp && "WhatsApp"].filter(Boolean).join(" + ") || "Call only"}</span>
                <Button variant={b.invited ? "secondary" : "primary"} disabled={b.invited || !!busy || (!b.email && !b.whatsapp)}
                  onClick={() => void inviteDir(b)}>{b.invited ? "Invited" : "Invite"}</Button>
              </div>
            ))}
            {!dir.length && (
              <p className="px-4 py-4 text-sm text-ink-2">{dirQ ? `No brand matches “${dirQ}”.` : "The brand directory is empty. It fills in when the latest database update is applied."}</p>
            )}
          </div>
        </Card>
      )}

      {!tournament.over && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* invite */}
          <Card className="space-y-4 p-5">
            <div>
              <h3 className="text-[17px] font-bold">Invite a brand</h3>
              <p className="text-sm text-ink-2">They get a link to say yes with their logo and what they&apos;ll offer. No account needed.</p>
            </div>
            <form className="space-y-3" onSubmit={async (e) => {
              e.preventDefault();
              const r = await run("host_invite_brand", {
                p_tournament: tournament.id, p_name: f.name, p_tier: f.tier, p_email: f.email || null, p_whatsapp: f.whatsapp || null, p_ask: f.ask,
              });
              if (!r.ok) return;
              const d = r.data as { invite: string; code: string; emailed: boolean; brand: string; whatsapp: string | null };
              setSent({ id: d.invite, code: d.code, brand: d.brand, whatsapp: d.whatsapp });
              setFlash(d.emailed ? `Invite emailed to ${d.brand}. Send it on WhatsApp too so they see it sooner.` : `Invite ready for ${d.brand}. Send it on WhatsApp.`);
              setF({ ...f, name: "", email: "", whatsapp: "" });
            }}>
              <Field label="Brand"><input className={inputCls} required minLength={2} maxLength={60} value={f.name} placeholder="e.g. Decathlon, Red Bull, a local clinic" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <div className="space-y-1.5">
                <span className="text-sm font-semibold">What you&apos;re asking for</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {TIERS.map((t) => (
                    <button type="button" key={t} onClick={() => setF({ ...f, tier: t })}
                      className={cx("rounded-xl border px-3 py-2 text-left", f.tier === t ? "border-brand bg-brand-soft" : "border-line hover:bg-surface-2")}>
                      <span className="block text-sm font-semibold">{TIER_LABEL[t]}</span>
                      <span className="block text-xs text-ink-3">{TIER_HINT[t]}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Email (optional)"><input className={inputCls} type="email" value={f.email} placeholder="marketing@brand.com" onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
                <Field label="WhatsApp (optional)"><input className={inputCls} type="tel" value={f.whatsapp} placeholder="98765 43210" onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></Field>
              </div>
              <Field label="Your pitch" hint="Who comes, what they get: players, footfall, logo spots, stall space, social posts.">
                <textarea className={cx(inputCls, "min-h-24")} maxLength={600} value={f.ask}
                  placeholder="64 players over 2 days, ~300 visitors. Logo on the event page and court banners, a stall by Court 1, a mention at prize-giving."
                  onChange={(e) => setF({ ...f, ask: e.target.value })} />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={!!busy || (!f.email && !f.whatsapp)}>{busy ? "Sending…" : "Send invite"}</Button>
                <span className="text-sm text-ink-3">Add an email or a WhatsApp number.</span>
              </div>
              {sent && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 px-4 py-3 text-sm">
                  <span className="flex-1">Send the invite to {sent.brand} on WhatsApp.</span>
                  <a className="inline-flex min-h-11 items-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink" href={shareHref(sent)} target="_blank" rel="noreferrer">Send on WhatsApp</a>
                </div>
              )}
            </form>
          </Card>

          {/* add directly */}
          <Card className="space-y-4 p-5">
            <div>
              <h3 className="text-[17px] font-bold">Already agreed? Add a sponsor</h3>
              <p className="text-sm text-ink-2">For a deal done on a call or in person. It goes straight onto the event page.</p>
            </div>
            {!add.open ? <Button variant="secondary" onClick={() => setAdd({ ...add, open: true })}>Add a sponsor</Button> : (
              <form className="space-y-3" onSubmit={async (e) => {
                e.preventDefault();
                const r = await run("host_add_sponsor", {
                  p_tournament: tournament.id, p_name: add.name, p_tier: add.tier, p_logo_url: add.logo || null, p_website: add.website || null,
                  p_tagline: add.tagline, p_offer: add.offer, p_amount: add.amount ? Number(add.amount) : null,
                });
                if (r.ok) { setFlash(`${add.name} is on the event page.`); setAdd({ open: false, name: "", tier: "partner", logo: "", website: "", tagline: "", offer: "", amount: "" }); }
              }}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Brand"><input className={inputCls} required minLength={2} maxLength={60} value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
                  <Field label="As">
                    <select className={inputCls} value={add.tier} onChange={(e) => setAdd({ ...add, tier: e.target.value as Tier })}>
                      {TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
                    </select>
                  </Field>
                  <Field label="Logo link (optional)" hint="An https:// image link"><input className={inputCls} value={add.logo} placeholder="https://…/logo.png" onChange={(e) => setAdd({ ...add, logo: e.target.value })} /></Field>
                  <Field label="Website (optional)"><input className={inputCls} value={add.website} placeholder="brand.com" onChange={(e) => setAdd({ ...add, website: e.target.value })} /></Field>
                </div>
                <Field label="Tagline on the event page (optional)"><input className={inputCls} maxLength={80} value={add.tagline} placeholder="Official ball partner" onChange={(e) => setAdd({ ...add, tagline: e.target.value })} /></Field>
                <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                  <Field label="What they're giving (private)"><input className={inputCls} maxLength={600} value={add.offer} placeholder="20 dozen balls, winners' vouchers" onChange={(e) => setAdd({ ...add, offer: e.target.value })} /></Field>
                  <Field label="Amount ₹ (private)"><input className={inputCls} inputMode="numeric" value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value.replace(/\D/g, "") })} /></Field>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={!!busy}>Add to the event page</Button>
                  <Button type="button" variant="ghost" onClick={() => setAdd({ ...add, open: false })}>Cancel</Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      )}

      {!!past.length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-2">Declined and expired ({past.length})</summary>
          <ul className="mt-2 space-y-1 text-ink-2">
            {past.map((s) => (
              <li key={s.id}><b className="text-ink">{s.brand_name}</b> · {s.status === "declined" ? `declined${s.reason ? `: “${s.reason}”` : ""}` : "no reply in time"}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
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
