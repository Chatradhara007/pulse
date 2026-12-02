"use client";

import { useState } from "react";
import { Button, cx, Field, inputCls, Notice } from "@/components/ui";
import { DIVISION_LABEL, type Division, type Level, LEVEL_LABEL, LEVEL_ORDER } from "@/lib/format";
import { useRpc } from "@/lib/use-rpc";

/** Any admin action: asks for a reason (it goes in the audit log), then runs. */
export function ReasonButton({ fn, args, label, prompt, variant = "secondary", className, reasonArg = "p_reason" }: {
  fn: string; args: Record<string, unknown>; label: string; prompt: string;
  variant?: "primary" | "secondary" | "danger" | "ghost"; className?: string; reasonArg?: string;
}) {
  const { run, busy, error } = useRpc();
  return (
    <span className={cx("inline-flex flex-col gap-1", className)}>
      <Button variant={variant} disabled={!!busy} onClick={() => {
        const reason = window.prompt(`${prompt}\n\nReason (required, kept in the audit log):`);
        if (reason && reason.trim().length >= 3) void run(fn, { ...args, [reasonArg]: reason.trim() });
      }}>{busy ? "…" : label}</Button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}

export function RecomputeButton({ disabled }: { disabled: boolean }) {
  return disabled
    ? <p className="text-sm font-semibold text-warn">A rating run is in progress…</p>
    : <ReasonButton fn="queue_recompute" args={{}} label="Recompute ratings now" prompt="Recompute every rating from the full match record?" />;
}

export function GrantHostForm() {
  const { run, busy, error } = useRpc();
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [ok, setOk] = useState<string | null>(null);
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      setOk(null);
      const r = await run("grant_host", { p_email: email, p_reason: reason });
      if (r.ok) { setOk(`${email} can now host. They get access the next time they open PULSE.`); setEmail(""); setReason(""); }
    }}>
      {error && <Notice tone="danger">{error}</Notice>}
      {ok && <Notice tone="brand">{ok}</Notice>}
      <Field label="Gmail address"><input type="email" required className={inputCls} placeholder="organiser@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Why (kept in the audit log)"><input required minLength={3} className={inputCls} placeholder="e.g. runs the Gachibowli monthly" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Button type="submit" disabled={!!busy}>{busy ? "Granting…" : "Grant host access"}</Button>
    </form>
  );
}

export function ThresholdForm({ division, pro, medium, hysteresis }: { division: Division; pro: number; medium: number; hysteresis: number }) {
  const { run, busy, error } = useRpc();
  const [f, setF] = useState({ pro: String(pro), medium: String(medium), hysteresis: String(hysteresis) });
  const changed = Number(f.pro) !== pro || Number(f.medium) !== medium || Number(f.hysteresis) !== hysteresis;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      const reason = window.prompt(`Change ${DIVISION_LABEL[division]} thresholds? Every player's level is recalculated.\n\nReason:`);
      if (reason && reason.trim().length >= 3) {
        void run("set_rating_config", { p_division: division, p_pro_min: Number(f.pro), p_medium_min: Number(f.medium), p_hysteresis: Number(f.hysteresis), p_reason: reason.trim() });
      }
    }}>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Advanced from"><input type="number" step="0.05" min={1} max={10} className={inputCls} value={f.pro} onChange={(e) => setF({ ...f, pro: e.target.value })} /></Field>
        <Field label="Intermediate from"><input type="number" step="0.05" min={1} max={10} className={inputCls} value={f.medium} onChange={(e) => setF({ ...f, medium: e.target.value })} /></Field>
        <Field label="Drop buffer"><input type="number" step="0.05" min={0} max={1} className={inputCls} value={f.hysteresis} onChange={(e) => setF({ ...f, hysteresis: e.target.value })} /></Field>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={!changed || !!busy}>{busy ? "Saving…" : "Save"}</Button>
    </form>
  );
}

export function FloorEditor({ playerId, divisions, floors }: { playerId: string; divisions: Division[]; floors: Partial<Record<Division, Level>> }) {
  const { run, busy, error } = useRpc();
  return (
    <div className="space-y-2">
      {divisions.map((d) => (
        <div key={d} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-20 font-semibold">{DIVISION_LABEL[d]}</span>
          {[null, ...[...LEVEL_ORDER].reverse()].map((l) => {
            const on = (floors[d] ?? null) === l;
            return (
              <button key={l ?? "none"} type="button" disabled={!!busy || on}
                className={cx("rounded-lg px-3 py-1.5 font-semibold", on ? "bg-ink text-bg" : "bg-surface-2")}
                onClick={() => {
                  const reason = window.prompt(l ? `Set a ${LEVEL_LABEL[l]} floor for ${DIVISION_LABEL[d]}? They can't enter below ${LEVEL_LABEL[l]}.\n\nReason:` : `Remove the ${DIVISION_LABEL[d]} floor?\n\nReason:`);
                  if (reason && reason.trim().length >= 3) void run("set_level_floor", { p_player: playerId, p_division: d, p_floor: l, p_reason: reason.trim() });
                }}>
                {l ? LEVEL_LABEL[l] : "No floor"}
              </button>
            );
          })}
        </div>
      ))}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}

export function PlayerEditForm({ id, name, gender, city }: { id: string; name: string; gender: "M" | "F"; city: string }) {
  const { run, busy, error } = useRpc();
  const [f, setF] = useState({ name, gender, city });
  const changed = f.name !== name || f.gender !== gender || f.city !== city;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      const reason = window.prompt("Save changes to this player?\n\nReason:");
      if (reason && reason.trim().length >= 3) void run("admin_update_player", { p_player: id, p_full_name: f.name, p_gender: f.gender, p_city: f.city, p_reason: reason.trim() });
    }}>
      <Field label="Full name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Gender">
          <select className={inputCls} value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as "M" | "F" })}>
            <option value="M">Men&apos;s</option><option value="F">Women&apos;s</option>
          </select>
        </Field>
        <Field label="City"><input className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={!changed || !!busy}>{busy ? "Saving…" : "Save"}</Button>
    </form>
  );
}

export function MergeForm({ sourceId }: { sourceId: string }) {
  const { run, busy, error } = useRpc();
  const [target, setTarget] = useState("");
  const [ok, setOk] = useState(false);
  if (ok) return <Notice tone="brand">Merged. Their histories are combined and ratings will recompute.</Notice>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const reason = window.prompt(`Merge ${sourceId} INTO ${target}? ${sourceId} disappears and its matches move to ${target}.\n\nReason:`);
      if (reason && reason.trim().length >= 3) {
        const r = await run("merge_players", { p_source: sourceId, p_target: target.trim().toUpperCase(), p_reason: reason.trim() });
        if (r.ok) setOk(true);
      }
    }}>
      <Field label="Merge this player into (player id)"><input className={cx(inputCls, "w-40")} placeholder="P01234" value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
      <Button type="submit" variant="danger" disabled={!target || !!busy}>Merge</Button>
      {error && <p className="w-full text-sm text-danger">{error}</p>}
    </form>
  );
}

export function ScoreEditor({ matchId, sets }: { matchId: string; sets: [number, number][] }) {
  const { run, busy, error } = useRpc();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(sets.map((s) => s.join("-")).join(", "));
  if (!open) return <button type="button" className="text-xs font-semibold text-brand" onClick={() => setOpen(true)}>Correct score</button>;
  return (
    <form className="flex w-full flex-wrap items-center gap-2" onSubmit={(e) => {
      e.preventDefault();
      const parsed = text.split(/[,\s]+/).filter(Boolean).map((s) => s.split("-").map(Number));
      if (parsed.some((p) => p.length !== 2 || p.some((n) => !Number.isInteger(n) || n < 0))) { window.alert("Write sets like 6-4, 3-6, 7-5"); return; }
      const reason = window.prompt("Correct this score? The rating engine recomputes if the event counts.\n\nReason:");
      if (reason && reason.trim().length >= 3) void run("admin_edit_score", { p_match: matchId, p_sets: parsed, p_reason: reason.trim() }).then((r) => r.ok && setOpen(false));
    }}>
      <input className="w-44 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" value={text} onChange={(e) => setText(e.target.value)} aria-label="Sets" />
      <Button type="submit" disabled={!!busy}>Save</Button>
      <button type="button" className="text-xs text-ink-3" onClick={() => setOpen(false)}>Cancel</button>
      {error && <span className="w-full text-xs text-danger">{error}</span>}
    </form>
  );
}

/** Attach a sign-in email / phone to an imported player. When that email is later
 *  used to sign in, the new account is linked to this player automatically. */
export function PlayerContactForm({ id }: { id: string }) {
  const { run, busy, error } = useRpc();
  const [f, setF] = useState({ email: "", phone: "" });
  const [ok, setOk] = useState(false);
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      const reason = window.prompt("Save these contact details on this player?\n\nReason:");
      if (reason && reason.trim().length >= 3) {
        const r = await run("admin_set_player_contact", { p_player: id, p_email: f.email.trim() || null, p_phone: f.phone.trim() || null, p_reason: reason.trim() });
        if (r.ok) { setOk(true); setF({ email: "", phone: "" }); }
      }
    }}>
      {ok && <Notice tone="brand">Saved. If this email signs in, the account is linked to this player automatically.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Gmail they will sign in with"><input type="email" className={inputCls} placeholder="player@gmail.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone"><input className={inputCls} inputMode="tel" placeholder="98765 43210" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={(!f.email && !f.phone) || !!busy}>{busy ? "Saving…" : "Save contact"}</Button>
    </form>
  );
}
