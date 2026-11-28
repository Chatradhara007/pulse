"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, ButtonLink, Card, cx, Notice, PageHeader } from "@/components/ui";
import { rupees, sections } from "@/lib/food";
import { fmtDateRange } from "@/lib/format";
import { useRpc } from "@/lib/use-rpc";
import type { Dashboard } from "./types";

const OVER = ["completed", "submitted", "cancelled"];

function left(iso: string) {
  const h = Math.floor((new Date(iso).getTime() - Date.now()) / 3600e3);
  return h < 1 ? "less than an hour left" : `${h} hour${h === 1 ? "" : "s"} left`;
}

export function PartnerHome({ d }: { d: Dashboard }) {
  const { run, busy, error } = useRpc();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const [pin, setPin] = useState<{ stall: string; token: string; pin: string } | null>(null);
  const current = d.stalls.filter((s) => !s.removed && !OVER.includes(s.status));
  const past = d.stalls.filter((s) => s.removed || OVER.includes(s.status));
  const p = d.partner;

  return (
    <div className="space-y-6">
      <PageHeader title={p.name} sub={[p.area, p.cuisines.join(", ")].filter(Boolean).join(" · ") || "Food partner"}
        action={<ButtonLink variant="secondary" href="/partner/setup">Menu &amp; details</ButtonLink>} />
      {error && <Notice tone="danger">{error}</Notice>}
      {!d.items.length && (
        <Notice title="Add your menu">Organisers can invite you, but you need a menu before you can accept. <Link className="font-semibold underline" href="/partner/setup?step=2">Add it now</Link></Notice>
      )}

      {d.invites.map((i) => (
        <Card key={i.id} className="flex flex-wrap items-center gap-4 border-lv-med/40 p-5">
          <div className="min-w-0 flex-[1_1_320px] space-y-1">
            <span className="inline-block rounded-full bg-lv-med-soft px-2.5 py-0.5 text-xs font-bold text-lv-med">New invite · {left(i.expires_at)}</span>
            <p className="text-lg font-bold">{i.tournament} invites you to set up a stall</p>
            <p className="text-sm text-ink-2">
              {[fmtDateRange(i.starts_on, i.ends_on), i.venue, i.players ? `about ${i.players} players` : null].filter(Boolean).join(" · ")}
              {i.note ? ` · “${i.note}”` : ""}
            </p>
          </div>
          <ButtonLink href={`/partner/invite/${i.id}?code=${i.code}`}>Review &amp; reply</ButtonLink>
        </Card>
      ))}

      {current.map((s) => {
        const state = s.accepting ? "Taking orders" : s.paused_by_host ? "Paused by the organiser" : "Closed for orders";
        return (
          <Card key={s.id} className={cx("space-y-4 p-5", s.accepting && "border-brand/60")}>
            <div className="flex flex-wrap items-center gap-4">
              <div className="min-w-0 flex-[1_1_280px] space-y-1">
                <span className={cx("inline-block rounded-full px-2.5 py-0.5 text-xs font-bold",
                  s.accepting ? "bg-brand-soft text-brand" : s.paused_by_host ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2")}>{state}</span>
                <p className="text-xl font-bold">{s.tournament}</p>
                <p className="text-sm text-ink-2">{[fmtDateRange(s.starts_on, s.ends_on), s.venue, `${s.items} items`].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex gap-6">
                <div><p className="text-xs text-ink-2">Orders</p><p className="score text-3xl font-bold leading-none">{s.orders}</p></div>
                <div><p className="text-xs text-ink-2">Waiting</p><p className={cx("score text-3xl font-bold leading-none", s.open > 0 && "text-live")}>{s.open}</p></div>
                <div><p className="text-xs text-ink-2">Sales</p><p className="score text-3xl font-bold leading-none">{rupees(s.sales)}</p></div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`/kitchen/${s.id}`} className="min-h-12 text-base">Open kitchen screen</ButtonLink>
              <Button variant="secondary" disabled={!!busy}
                onClick={() => void run("kitchen_set_accepting", { p_token: s.id, p_pin: "", p_accepting: !s.accepting })}>
                {s.accepting ? "Stop taking orders" : "Open for orders"}
              </Button>
              <Button variant="secondary" disabled={!!busy}
                onClick={async () => {
                  if (s.staff_pin && !window.confirm("Make a new staff PIN? Helpers using the old one are logged out.")) return;
                  const r = await run("partner_staff_pin", { p_stall: s.id });
                  if (r.ok) setPin({ stall: s.id, ...(r.data as { token: string; pin: string }) });
                }}>{s.staff_pin ? "New staff PIN" : "Staff PIN for helpers"}</Button>
            </div>
            {pin?.stall === s.id && (
              <div className="space-y-2 rounded-xl border border-brand/40 bg-surface-2 p-4 text-sm">
                <p className="text-ink-2">Give this to helpers who run the kitchen on another phone. Shown once.</p>
                <p className="break-all">{origin}/kitchen/{pin.token}</p>
                <p>PIN <span className="score ml-1 text-3xl font-bold tracking-[0.2em] text-brand">{pin.pin}</span></p>
                <a className="inline-flex min-h-11 items-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink" target="_blank" rel="noreferrer"
                  href={`https://wa.me/?text=${encodeURIComponent(`${p.name} kitchen screen for ${s.tournament}:\n${origin}/kitchen/${pin.token}\nPIN: ${pin.pin}`)}`}>Send on WhatsApp</a>
              </div>
            )}
          </Card>
        );
      })}

      {!d.invites.length && !current.length && (
        <Card className="border-dashed p-8 text-center">
          <p className="font-semibold">No events right now</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">When an organiser invites {p.name}, it shows up here and in your email.</p>
        </Card>
      )}

      <div className="flex flex-wrap items-start gap-5">
        {past.length > 0 && (
          <Card className="min-w-0 flex-[999_1_480px] p-5">
            <h2 className="mb-2 font-bold">Past events</h2>
            <div className="divide-y divide-line">
              {past.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="min-w-0 flex-1"><b className="block">{s.tournament}</b><span className="text-ink-2">{fmtDateRange(s.starts_on, s.ends_on)}{s.removed ? " · removed by the organiser" : ""}</span></span>
                  <span className="score text-lg">{s.orders} orders</span>
                  <span className="score w-24 text-right text-lg font-bold">{rupees(s.sales)}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
        <Card className="min-w-0 flex-[1_1_280px] space-y-2 p-5">
          <h2 className="font-bold">My menu</h2>
          <p className="text-sm text-ink-2">
            <span className="score text-xl text-ink">{d.items.length}</span> items in {sections(d.items).length} section{sections(d.items).length === 1 ? "" : "s"}.
            Changes apply from your next event; for today, use “Sold out?” on the kitchen screen.
          </p>
          <p className="text-sm text-ink-2">
            Payments: {[p.pay_upi && p.upi_id ? `UPI to ${p.upi_id}` : null, p.pay_counter ? "pay at the counter" : null].filter(Boolean).join(" and ")}.
          </p>
          {p.phone && <p className="text-sm text-ink-2">Order calls go to {p.phone}.</p>}
          <ButtonLink variant="secondary" href="/partner/setup?step=2" className="w-full">Edit menu</ButtonLink>
        </Card>
      </div>
    </div>
  );
}
