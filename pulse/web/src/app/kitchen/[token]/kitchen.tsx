"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, cx, inputCls, Notice } from "@/components/ui";
import { VegMark } from "@/components/veg-mark";
import { type FoodOrder, type OrderStatus, orderLabel, rupees } from "@/lib/food";
import { fmtTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

type Board = {
  stall: { id: string; name: string; location: string; accepting: boolean; upi_id: string | null; paused_by_host?: boolean };
  tournament: { id: string; name: string };
  orders: FoodOrder[];
  items: { id: string; name: string; section: string; available: boolean }[];
  today: { orders: number; sales: number };
};

const pinKey = (t: string) => `pulse.kitchen.${t.slice(0, 8)}`;
function readPin(t: string) { try { return localStorage.getItem(pinKey(t)) ?? ""; } catch { return ""; } }
function writePin(t: string, p: string | null) { try { if (p) localStorage.setItem(pinKey(t), p); else localStorage.removeItem(pinKey(t)); } catch { /* fine */ } }

/** A short two-tone chime, made in the browser (no sound file to load). */
function chime(ctx: AudioContext | null) {
  if (!ctx) return;
  const now = ctx.currentTime;
  [880, 1320].forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f; o.type = "sine";
    g.gain.setValueAtTime(0.0001, now + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.4, now + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(now + i * 0.18); o.stop(now + i * 0.18 + 0.4);
  });
}

const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  return m < 1 ? "just now" : `${m} min`;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Stall: incoming orders, one tap per stage. The owner opens it from their account
 *  (the link holds the stall id); helpers use the staff link + a 4-digit PIN. */
export function Kitchen({ token }: { token: string }) {
  const owner = UUID.test(token);
  const [pin, setPin] = useState("");
  const [entered, setEntered] = useState(owner);
  const [deadMsg, setDeadMsg] = useState("");
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dead, setDead] = useState(false);
  const [view, setView] = useState<"orders" | "menu">("orders");
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sound, setSound] = useState(true);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => { if (owner) return; const p = readPin(token); if (p) { setPin(p); setEntered(true); } }, [token, owner]);

  const load = useCallback(async (p: string) => {
    const { data, error } = await createClient().rpc("kitchen_board", { p_token: token, p_pin: p });
    if (error) {
      if (error.code === "42501") { setDead(true); setDeadMsg(error.message); if (!owner) writePin(token, null); }
      else setError(error.message);
      return false;
    }
    const d = data as unknown as Board | { error: string };
    if ("error" in d) { setError(d.error); setEntered(false); writePin(token, null); return false; }
    setError(null);
    // ring for orders we haven't seen before (not on the first load)
    const fresh = d.orders.filter((o) => o.status === "placed" && !seen.current?.has(o.id));
    if (seen.current && fresh.length) {
      if (sound) chime(audio.current);
      try { navigator.vibrate?.(300); } catch { /* not supported */ }
    }
    seen.current = new Set(d.orders.map((o) => o.id));
    setBoard(d);
    return true;
  }, [token, sound]);

  useEffect(() => {
    if (!entered || dead) return;
    void load(pin);
    const t = setInterval(() => { void load(pin); setNow(Date.now()); }, 4000);
    return () => clearInterval(t);
  }, [entered, dead, pin, load]);

  // keep the screen awake while the kitchen is open (where supported)
  useEffect(() => {
    if (!entered) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const get = () => nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {});
    void get();
    const vis = () => { if (document.visibilityState === "visible") void get(); };
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); void lock?.release().catch(() => {}); };
  }, [entered]);

  async function act(tag: string, fn: string, args: Record<string, unknown>) {
    setBusy(tag);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await createClient().rpc(fn as any, { p_token: token, p_pin: pin, ...args } as any);
    setBusy(null);
    if (error) { setError(error.message); return; }
    await load(pin);
  }

  if (dead) {
    return (
      <div className="mx-auto max-w-md py-16">
        <Notice tone="danger" title={owner ? "Can't open this kitchen" : "This kitchen link no longer works"}>
          {deadMsg || "The PIN was reset, too many wrong PINs were tried (wait 15 minutes), or the event has ended."}
          {owner
            ? <> <a className="font-semibold underline" href={`/login?next=${encodeURIComponent(`/kitchen/${token}`)}`}>Sign in</a> or go to <a className="font-semibold underline" href="/partner">My events</a>.</>
            : " Ask the stall owner for a new link and PIN."}
        </Notice>
      </div>
    );
  }

  if (!entered) {
    return (
      <form className="mx-auto max-w-sm space-y-5 py-16 text-center" onSubmit={async (e) => {
        e.preventDefault();
        audio.current ??= new AudioContext();       // unlock sound with this tap
        writePin(token, pin);
        setEntered(true);
      }}>
        <p className="text-sm font-semibold uppercase tracking-[0.1em] text-ink-2">PULSE kitchen</p>
        <h1 className="text-2xl font-bold">Enter the stall PIN</h1>
        <input className={cx(inputCls, "score text-center text-5xl tracking-[0.4em]")} inputMode="numeric" autoComplete="one-time-code"
          maxLength={4} autoFocus aria-label="4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" className="min-h-14 w-full text-base" disabled={pin.length !== 4}>Open kitchen</Button>
        <p className="text-xs text-ink-3">The stall owner sent you this PIN with the link.</p>
      </form>
    );
  }

  if (!board) return <p className="py-16 text-center text-ink-2">{error ?? "Opening the kitchen…"}</p>;

  const orders = board.orders;
  const cols: { key: string; title: string; match: OrderStatus[] }[] = [
    { key: "new", title: "New", match: ["placed"] },
    { key: "cook", title: "Preparing", match: ["accepted", "preparing"] },
    { key: "ready", title: "Ready", match: ["ready"] },
  ];
  const closed = orders.filter((o) => o.status === "done" || o.status === "cancelled").reverse();

  return (
    <div className="space-y-4" onPointerDown={() => { audio.current ??= new AudioContext(); void audio.current.resume?.(); }}>
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{board.stall.name}</h1>
          <p className="text-sm text-ink-2">{board.tournament.name} · today {board.today.orders} orders · <span className="score text-base">{rupees(board.today.sales)}</span></p>
        </div>
        <button type="button" onClick={() => setSound(!sound)} aria-pressed={sound}
          className={cx("min-h-11 rounded-[10px] border px-3 text-sm font-semibold", sound ? "border-line" : "border-warn text-warn")}>
          {sound ? "🔔 Sound on" : "🔕 Sound off"}
        </button>
        <button type="button" disabled={busy === "acc"} onClick={() => void act("acc", "kitchen_set_accepting", { p_accepting: !board.stall.accepting })}
          className={cx("min-h-11 rounded-[10px] px-4 text-sm font-bold", board.stall.accepting ? "bg-lv-beg-soft text-lv-beg" : "bg-danger-soft text-danger")}>
          {board.stall.accepting ? "● Taking orders" : "● Paused · tap to open"}
        </button>
      </header>

      {board.stall.paused_by_host && (
        <Notice title="The organiser paused food orders">New orders are stopped for every stall right now. They'll reopen when the organiser resumes, or tap the button above to reopen yours.</Notice>
      )}
      {owner && <a href="/partner" className="inline-block text-sm font-medium text-ink-2 hover:text-ink">← My events</a>}

      <div className="flex gap-1 border-b border-line">
        {(["orders", "menu"] as const).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} aria-current={view === v ? "page" : undefined}
            className={cx("-mb-px border-b-2 px-4 py-2.5 text-[15px] font-semibold", view === v ? "border-brand text-ink" : "border-transparent text-ink-2")}>
            {v === "orders" ? "Orders" : "Sold out?"}
          </button>
        ))}
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      {view === "orders" ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            {cols.map((c) => {
              const list = orders.filter((o) => c.match.includes(o.status));
              return (
                <section key={c.key} className="space-y-3 rounded-2xl bg-surface-2/50 p-3">
                  <h2 className="flex items-center gap-2 px-1 text-sm font-bold uppercase tracking-[0.08em] text-ink-2">
                    {c.title}<span className={cx("score rounded-full px-2 text-base", c.key === "new" && list.length ? "bg-live text-bg" : "bg-line text-ink")}>{list.length}</span>
                  </h2>
                  {list.map((o) => <Ticket key={o.id} o={o} now={now} busy={busy} act={act} />)}
                  {!list.length && <p className="px-1 py-6 text-center text-sm text-ink-3">{c.key === "new" ? "New orders ring here." : "Nothing here."}</p>}
                </section>
              );
            })}
          </div>
          {closed.length > 0 && (
            <details className="rounded-2xl border border-line">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink-2">Finished in the last 30 min ({closed.length})</summary>
              <div className="divide-y divide-line">
                {closed.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="score w-12 text-lg font-bold">{orderLabel(o.number)}</span>
                    <span className="min-w-0 flex-1 truncate">{o.name} · {o.items.map((l) => `${l.qty}× ${l.name}`).join(", ")}</span>
                    <span className={o.status === "cancelled" ? "text-danger" : "text-ink-2"}>{o.status === "cancelled" ? "Cancelled" : "Done"}</span>
                    {o.status === "done" && !o.paid && (
                      <Button variant="secondary" className="min-h-9 py-1" disabled={!!busy} onClick={() => void act(`p${o.id}`, "kitchen_set_paid", { p_order: o.id, p_paid: true })}>
                        Mark paid {rupees(o.total)}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {board.items.map((i) => (
            <button key={i.id} type="button" disabled={busy === i.id} onClick={() => void act(i.id, "kitchen_set_available", { p_item: i.id, p_available: !i.available })}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
              <span className="min-w-0 flex-1">
                <span className={cx("block font-semibold", !i.available && "text-ink-3 line-through")}>{i.name}</span>
                <span className="block text-xs text-ink-3">{i.section}</span>
              </span>
              <span className={cx("rounded-full px-3 py-1 text-sm font-bold", i.available ? "bg-lv-beg-soft text-lv-beg" : "bg-danger-soft text-danger")}>
                {i.available ? "Available" : "Sold out"}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Ticket({ o, now, busy, act }: {
  o: FoodOrder; now: number; busy: string | null;
  act: (tag: string, fn: string, args: Record<string, unknown>) => Promise<void>;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("Sold out");
  const late = now - new Date(o.created_at).getTime() > 10 * 60000;
  const next: { to: OrderStatus; label: string } =
    o.status === "placed" ? { to: "preparing", label: "Accept & start" }
    : o.status === "ready" ? { to: "done", label: o.fulfilment === "court" ? "Delivered" : "Collected" }
    : { to: "ready", label: "Ready" };
  const b = busy?.endsWith(o.id) ?? false;
  return (
    <article className={cx("space-y-3 rounded-xl border bg-surface p-4", o.status === "placed" ? "border-live" : o.status === "ready" ? "border-brand" : "border-line")}>
      <div className="flex items-start gap-3">
        <span className="score text-4xl font-bold leading-none">{orderLabel(o.number)}</span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="truncate font-semibold">{o.name}</p>
          <p className={cx("text-xs", late && o.status !== "ready" ? "font-bold text-live" : "text-ink-3")}>{fmtTime(o.created_at)} · {ago(o.created_at, now)}</p>
        </div>
        <span className={cx("rounded-full px-2.5 py-1 text-xs font-bold", o.fulfilment === "court" ? "bg-lv-mix-soft text-lv-mix" : "bg-surface-2 text-ink-2")}>
          {o.fulfilment === "court" ? `→ ${o.court}` : "Pickup"}
        </span>
      </div>
      <ul className="space-y-1 text-[17px]">
        {o.items.map((l) => (
          <li key={l.item} className="flex items-center gap-2"><VegMark veg={l.veg} /><b className="score text-xl">{l.qty}×</b>{l.name}</li>
        ))}
      </ul>
      {o.note && <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">“{o.note}”</p>}
      <div className="flex items-center gap-2 text-sm">
        <span className="score text-xl font-bold">{rupees(o.total)}</span>
        <button type="button" disabled={b} onClick={() => void act(`p${o.id}`, "kitchen_set_paid", { p_order: o.id, p_paid: !o.paid })}
          className={cx("rounded-full px-3 py-1 text-xs font-bold", o.paid ? "bg-lv-beg-soft text-lv-beg" : "bg-warn-soft text-warn")}>
          {o.paid ? "✓ Paid" : o.pay_mode === "upi" ? "UPI: check & tap" : "Collect at counter"}
        </button>
        {o.phone && <a href={`tel:${o.phone}`} className="ml-auto text-xs font-semibold text-ink-2 underline">Call</a>}
      </div>
      {rejecting ? (
        <div className="space-y-2">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason (the customer sees it)" />
          <div className="flex gap-2">
            <Button variant="danger" className="flex-1" disabled={b || !reason.trim()}
              onClick={() => void act(`x${o.id}`, "kitchen_set_status", { p_order: o.id, p_status: "cancelled", p_reason: reason })}>Cancel order</Button>
            <Button variant="secondary" onClick={() => setRejecting(false)}>Back</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button className="min-h-12 flex-1 text-base" disabled={b} onClick={() => void act(`s${o.id}`, "kitchen_set_status", { p_order: o.id, p_status: next.to })}>{next.label}</Button>
          {o.status === "placed" && <Button variant="secondary" disabled={b} onClick={() => setRejecting(true)}>Reject</Button>}
          {o.status === "preparing" || o.status === "accepted" ? (
            <Button variant="secondary" disabled={b} onClick={() => setRejecting(true)} aria-label="Cancel this order">✕</Button>
          ) : null}
        </div>
      )}
    </article>
  );
}
