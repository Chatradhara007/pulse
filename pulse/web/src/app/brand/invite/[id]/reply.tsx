"use client";

import { useState } from "react";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { fmtDateRange } from "@/lib/format";
import { useRpc } from "@/lib/use-rpc";

export type BrandInviteView = {
  id: string; brand: string; tier: string; tier_label: string; ask: string; status: string; expires_at: string | null;
  tournament: string; tournament_id: string; starts_on: string; ends_on: string; venue: string; host: string; players: number;
  sponsors: string[]; logo_url: string | null; website: string | null; tagline: string;
};

export function BrandReply({ v, id, code, error: loadError }: { v: BrandInviteView | null; id: string; code: string; error: string | null }) {
  const { run, busy, error } = useRpc();
  const [mode, setMode] = useState<"view" | "yes" | "no">("view");
  const [done, setDone] = useState<"accepted" | "declined" | null>(null);
  const [f, setF] = useState({ name: v?.brand ?? "", logo: v?.logo_url ?? "", website: v?.website ?? "", tagline: v?.tagline ?? "", offer: "", reason: "" });

  if (!v) return <Notice tone="danger" title="We couldn't open this invite">{loadError ?? "Open the link again from the message you got."}</Notice>;
  const status = done ?? v.status;

  if (status !== "pending") {
    const msg: Record<string, [string, string]> = {
      accepted: ["You're on board", `${f.name || v.brand} now shows on the ${v.tournament} page under “Supported by”. ${v.host} will be in touch about the details.`],
      declined: ["Reply sent", `We've let ${v.host} know. Thanks for considering ${v.tournament}.`],
      expired: ["This invite has expired", `Ask ${v.host} to send a new one.`],
      cancelled: ["This invite was withdrawn", "The organiser cancelled it."],
      removed: ["This partnership has ended", "The organiser removed it from the event page."],
    };
    const [t, b] = msg[status] ?? ["This invite is closed", ""];
    return (
      <Card className="space-y-3 p-6 text-center">
        <p className="text-xl font-bold">{t}</p>
        <p className="text-sm text-ink-2">{b}</p>
        {status === "accepted" && <a href={`/tournaments/${v.tournament_id}`} className="inline-block font-semibold text-brand">See the event page →</a>}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-6">
        <p className="text-xs font-bold uppercase tracking-[0.1em] text-brand">Partnership invite</p>
        <h1 className="text-2xl font-bold leading-tight">{v.host} would like {v.brand} as {v.tier_label.toLowerCase()} at {v.tournament}</h1>
        <p className="text-sm text-ink-2">
          {fmtDateRange(v.starts_on, v.ends_on)}{v.venue ? ` · ${v.venue}` : ""}{v.players > 0 ? ` · about ${v.players} players` : ""}
        </p>
        {v.ask && <blockquote className="rounded-xl bg-surface-2 px-4 py-3 text-[15px]">“{v.ask}”</blockquote>}
        {!!v.sponsors.length && <p className="text-sm text-ink-2">Already on board: {v.sponsors.join(", ")}</p>}
        {v.expires_at && <p className="text-xs text-ink-3">Reply by {new Date(v.expires_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.</p>}
        {mode === "view" && (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button onClick={() => setMode("yes")}>Yes, we&apos;re in</Button>
            <Button variant="secondary" onClick={() => setMode("no")}>Not this time</Button>
          </div>
        )}
      </Card>

      {error && <Notice tone="danger">{error}</Notice>}

      {mode === "yes" && (
        <Card className="p-6">
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            const r = await run("respond_brand_invite", {
              p_invite: id, p_code: code, p_accept: true, p_name: f.name, p_logo_url: f.logo || null,
              p_website: f.website || null, p_tagline: f.tagline, p_offer: f.offer,
            }, { refresh: false });
            if (r.ok) setDone("accepted");
          }}>
            <h2 className="text-lg font-bold">How you&apos;ll show on the event page</h2>
            <Field label="Brand name"><input className={inputCls} required minLength={2} maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Logo link (optional)" hint="A link to your logo image that starts with https://, e.g. from your website.">
              <input className={inputCls} value={f.logo} placeholder="https://yourbrand.com/logo.png" onChange={(e) => setF({ ...f, logo: e.target.value })} />
            </Field>
            {f.logo.startsWith("https://") && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.logo} alt="Logo preview" className="h-16 w-16 rounded-lg border border-line bg-white object-contain p-1" />
            )}
            <Field label="Website (optional)"><input className={inputCls} value={f.website} placeholder="yourbrand.com" onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
            <Field label="Tagline (optional)" hint="One line under your logo."><input className={inputCls} maxLength={80} value={f.tagline} placeholder={`Official ${v.tier === "prizes" ? "prize" : "ball"} partner`} onChange={(e) => setF({ ...f, tagline: e.target.value })} /></Field>
            <Field label="What you'd like to offer" hint="Only the organiser sees this.">
              <textarea className={cx(inputCls, "min-h-24")} maxLength={600} value={f.offer} placeholder="₹25,000, 10 dozen balls, vouchers for the winners, a stall on day 2"
                onChange={(e) => setF({ ...f, offer: e.target.value })} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" disabled={!!busy}>{busy ? "Sending…" : "Confirm"}</Button>
              <Button type="button" variant="ghost" onClick={() => setMode("view")}>Back</Button>
            </div>
          </form>
        </Card>
      )}

      {mode === "no" && (
        <Card className="p-6">
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            const r = await run("respond_brand_invite", { p_invite: id, p_code: code, p_accept: false, p_reason: f.reason }, { refresh: false });
            if (r.ok) setDone("declined");
          }}>
            <h2 className="text-lg font-bold">No problem</h2>
            <div className="flex flex-wrap gap-2">
              {["Budget is used up", "Not our audience", "Timing doesn't work", "Ask us next time"].map((x) => (
                <button type="button" key={x} onClick={() => setF({ ...f, reason: x })}
                  className={cx("rounded-full border px-3 py-1.5 text-sm", f.reason === x ? "border-brand bg-brand-soft" : "border-line")}>{x}</button>
              ))}
            </div>
            <Field label="Tell the organiser why (optional)"><input className={inputCls} maxLength={200} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
            <div className="flex gap-2">
              <Button type="submit" disabled={!!busy}>{busy ? "Sending…" : "Send reply"}</Button>
              <Button type="button" variant="ghost" onClick={() => setMode("view")}>Back</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
