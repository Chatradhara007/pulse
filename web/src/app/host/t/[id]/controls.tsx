"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, cx, Field, inputCls, Notice } from "@/components/ui";
import {
  DIVISION_LABEL, type Division, DIVISIONS, type Level, LEVEL_LABEL, LEVEL_ORDER, type TournamentStatus,
} from "@/lib/format";
import { useRpc } from "@/lib/use-rpc";

const small = "rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm";

// ── status ──────────────────────────────────────────────────────────────
const NEXT: Partial<Record<TournamentStatus, { to: TournamentStatus | "submit"; label: string; tone?: "secondary" | "primary"; confirm?: string }[]>> = {
  draft: [{ to: "open", label: "Open registration" }],
  open: [{ to: "closed", label: "Close registration" }, { to: "live", label: "Start the tournament" }, { to: "draft", label: "Back to draft", tone: "secondary" }],
  closed: [{ to: "live", label: "Start the tournament" }, { to: "open", label: "Reopen registration", tone: "secondary" }],
  live: [{ to: "completed", label: "Mark completed" }],
  completed: [
    { to: "submit", label: "Submit results", confirm: "After submitting you can't change scores. Corrections go through the admin. Submit now?" },
    { to: "live", label: "Back to live", tone: "secondary" },
  ],
};

export function StatusControls({ tournamentId, status }: { tournamentId: string; status: TournamentStatus }) {
  const { run, busy, error } = useRpc();
  const options = NEXT[status] ?? [];
  return (
    <div className="space-y-2">
      {error && <Notice tone="danger">{error}</Notice>}
      {options.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {options.map((o, i) => (
            <Button key={o.to} variant={o.tone ?? (i === 0 ? "primary" : "secondary")} disabled={!!busy}
              onClick={() => {
                if (o.confirm && !window.confirm(o.confirm)) return;
                if (o.to === "submit") void run("submit_tournament", { p_tournament: tournamentId }, { tag: o.to });
                else void run("set_tournament_status", { p_tournament: tournamentId, p_status: o.to }, { tag: o.to });
              }}>
              {busy === o.to ? "…" : o.label}
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink-2">Results are submitted. The admin decides whether this event counts toward ratings. You can still add video links.</p>
      )}
    </div>
  );
}

// ── details ─────────────────────────────────────────────────────────────
export function DetailsEditor({ t }: { t: { id: string; name: string; venue: string; description: string; starts_on: string; ends_on: string; registration_closes_at: string | null } }) {
  const { run, busy, error } = useRpc();
  const [open, setOpen] = useState(false);
  const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
  const [f, setF] = useState({ ...t, closes: toLocal(t.registration_closes_at) });
  if (!open) return <button type="button" className="text-sm font-semibold text-brand" onClick={() => setOpen(true)}>Edit details</button>;
  return (
    <form className="space-y-3 border-t border-line pt-3" onSubmit={async (e) => {
      e.preventDefault();
      const r = await run("update_tournament", {
        p_tournament: t.id, p_name: f.name, p_venue: f.venue, p_description: f.description,
        p_starts_on: f.starts_on, p_ends_on: f.ends_on, p_registration_closes_at: f.closes ? new Date(f.closes).toISOString() : null,
      });
      if (r.ok) setOpen(false);
    }}>
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Venue"><input className={inputCls} value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts"><input type="date" className={inputCls} value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} /></Field>
        <Field label="Ends"><input type="date" className={inputCls} value={f.ends_on} onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
      </div>
      <Field label="Registration closes"><input type="datetime-local" className={inputCls} value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></Field>
      <Field label="Details"><textarea className={cx(inputCls, "min-h-24")} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button type="submit" disabled={!!busy}>{busy ? "Saving…" : "Save"}</Button>
      </div>
    </form>
  );
}

// ── categories ──────────────────────────────────────────────────────────
export function CategoryControls({ categoryId, tournamentId, division, level, maxTeams, fee, format }: {
  categoryId: string; tournamentId: string; division: Division; level: Level; maxTeams: number; fee: number; format: string;
}) {
  const { run, busy, error } = useRpc();
  const [max, setMax] = useState(maxTeams);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label className="flex items-center gap-1.5">Max teams
        <input type="number" min={2} max={256} value={max} onChange={(e) => setMax(Number(e.target.value))} className={cx(small, "w-20")} />
      </label>
      {max !== maxTeams && (
        <button type="button" className="font-semibold text-brand" disabled={!!busy}
          onClick={() => run("upsert_category", { p_tournament: tournamentId, p_division: division, p_level: level, p_max_teams: max, p_entry_fee: fee, p_format: format })}>
          Save
        </button>
      )}
      <button type="button" className="ml-auto text-ink-3 hover:text-danger" disabled={!!busy}
        onClick={() => { if (window.confirm("Remove this category?")) void run("delete_category", { p_category: categoryId }); }}>
        Remove category
      </button>
      {error && <p className="w-full text-danger">{error}</p>}
    </div>
  );
}

export function AddCategory({ tournamentId, existing }: { tournamentId: string; existing: string[] }) {
  const { run, busy, error } = useRpc();
  const free = DIVISIONS.flatMap((d) => LEVEL_ORDER.map((l) => `${d}:${l}`)).filter((k) => !existing.includes(k));
  const [pick, setPick] = useState(free[0] ?? "");
  const [max, setMax] = useState(16);
  if (!free.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-line p-4 text-sm">
      <span className="font-semibold">Add category</span>
      <select className={small} value={pick} onChange={(e) => setPick(e.target.value)}>
        {free.map((k) => {
          const [d, l] = k.split(":") as [Division, Level];
          return <option key={k} value={k}>{DIVISION_LABEL[d]} {LEVEL_LABEL[l]}</option>;
        })}
      </select>
      <label className="flex items-center gap-1.5">Teams <input type="number" min={2} value={max} onChange={(e) => setMax(Number(e.target.value))} className={cx(small, "w-20")} /></label>
      <Button disabled={!!busy || !pick} onClick={() => {
        const [d, l] = pick.split(":");
        void run("upsert_category", { p_tournament: tournamentId, p_division: d, p_level: l, p_max_teams: max, p_entry_fee: 0, p_format: "groups_knockout" });
      }}>Add</Button>
      {error && <p className="w-full text-danger">{error}</p>}
    </div>
  );
}

// ── entrants ────────────────────────────────────────────────────────────
export function EntryWithdraw({ entryId, label }: { entryId: string; label: string }) {
  const { run, busy, error } = useRpc();
  return (
    <>
      <button type="button" className="text-xs font-semibold text-ink-3 hover:text-danger" disabled={!!busy}
        onClick={() => {
          const reason = window.prompt(`Withdraw ${label}? Reason (kept in the log):`);
          if (reason) void run("host_withdraw_entry", { p_entry: entryId, p_reason: reason });
        }}>
        Withdraw
      </button>
      {error && <span className="w-full text-xs text-danger">{error}</span>}
    </>
  );
}

export function PairPool({ categoryId }: { categoryId: string }) {
  const { run, busy, error } = useRpc();
  const [result, setResult] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {result && <span className="font-semibold">{result}</span>}
      {error && <span className="text-danger">{error}</span>}
      <button type="button" disabled={!!busy} className="rounded-lg bg-warn px-3 py-1.5 font-semibold text-white"
        onClick={async () => {
          const r = await run("pair_solo_pool", { p_category: categoryId });
          if (r.ok) setResult(`${r.data} team${r.data === 1 ? "" : "s"} paired`);
        }}>
        {busy ? "Pairing…" : "Pair by rating"}
      </button>
    </span>
  );
}

// ── matches ─────────────────────────────────────────────────────────────
export function MatchCreator({ categoryId, teams, defaultDate }: { categoryId: string; teams: { id: string; name: string }[]; defaultDate: string }) {
  const { run, busy, error } = useRpc();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ a: "", b: "", stage: "group", round: "Group stage", court: "", time: "" });
  if (!open) return <button type="button" className="text-sm font-semibold text-brand" onClick={() => setOpen(true)}>+ Add a match</button>;
  return (
    <form className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm" onSubmit={async (e) => {
      e.preventDefault();
      const r = await run("create_match", {
        p_category: categoryId, p_entry_a: f.a, p_entry_b: f.b, p_stage: f.stage, p_round_label: f.round, p_court: f.court,
        p_scheduled_at: f.time ? new Date(`${defaultDate}T${f.time}`).toISOString() : null,
      });
      if (r.ok) setF({ ...f, a: "", b: "" });
    }}>
      <div className="grid gap-2 sm:grid-cols-2">
        {(["a", "b"] as const).map((side) => (
          <select key={side} required className={cx(small, "w-full")} value={f[side]} onChange={(e) => setF({ ...f, [side]: e.target.value })}>
            <option value="">{side === "a" ? "Team A" : "Team B"}…</option>
            {teams.filter((t) => t.id !== (side === "a" ? f.b : f.a)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={small} value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value, round: e.target.value === "knockout" ? "Quarter-final" : f.round })}>
          <option value="group">Group</option><option value="knockout">Knockout</option><option value="plate">Plate</option>
          <option value="americano">Americano</option><option value="supertiebreak">Super tie-break</option>
        </select>
        <input className={cx(small, "w-36")} placeholder="Round (e.g. Group A)" value={f.round} onChange={(e) => setF({ ...f, round: e.target.value })} />
        <input className={cx(small, "w-24")} placeholder="Court" value={f.court} onChange={(e) => setF({ ...f, court: e.target.value })} />
        <input type="time" className={small} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} aria-label="Start time" />
      </div>
      {error && <p className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Done</Button>
        <Button type="submit" disabled={!!busy || !f.a || !f.b}>{busy ? "Adding…" : "Add match"}</Button>
      </div>
    </form>
  );
}

export function DeleteMatch({ matchId }: { matchId: string }) {
  const { run, busy } = useRpc();
  const router = useRouter();
  return (
    <button type="button" className="text-xs text-ink-3 hover:text-danger" disabled={!!busy}
      onClick={async () => { if (window.confirm("Delete this match?")) { await run("delete_match", { p_match: matchId }); router.refresh(); } }}>
      Delete
    </button>
  );
}
