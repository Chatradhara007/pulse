"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useCreateConfirm } from "@/components/create-confirm";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { ScoringEditor } from "@/components/scoring-editor";
import { categoryLabel, DIVISION_LABEL, type Division, DIVISIONS, fmtDateRange, type Level, LEVEL_LABEL, LEVEL_ORDER, plural } from "@/lib/format";
import type { Scoring } from "@/lib/queries";
import { scoringLabel } from "@/lib/scoring";
import { createClient } from "@/lib/supabase/client";

type Settings = { max_teams: number; entry_fee: number; scoring: Scoring };
const key = (d: Division, l: Level) => `${d}:${l}`;
const DEFAULTS: Settings = { max_teams: 16, entry_fee: 0, scoring: "bo3" };

/**
 * New padel tournament in three short steps: the event, which categories, and the
 * rules. Rules are set once for every category; a category can be changed on its
 * own under "Different rules for one category". Same create_tournament call as before.
 */
export function TournamentForm() {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ name: "", venue: "", description: "", starts_on: today, ends_on: today, closes: "" });
  const [on, setOn] = useState<Set<string>>(() => new Set([key("MD", "medium")]));
  const [base, setBase] = useState<Settings>(DEFAULTS);
  const [custom, setCustom] = useState<Record<string, Partial<Settings>>>({});
  const [showCustom, setShowCustom] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirmThen, dialog, checking } = useCreateConfirm();

  const chosen = useMemo(() => [...on].map((k) => {
    const [division, level] = k.split(":") as [Division, Level];
    return { k, division, level, ...base, ...custom[k] };
  }).sort((a, b) => DIVISIONS.indexOf(a.division) - DIVISIONS.indexOf(b.division) || LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level)), [on, base, custom]);

  const toggle = (k: string) => setOn((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const setOne = (k: string, patch: Partial<Settings>) => setCustom((c) => ({ ...c, [k]: { ...c[k], ...patch } }));

  // Plan hosts see a final summary popup first (create-confirm.tsx); admins and admin-granted hosts don't.
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen.length) { setErr("Pick at least one category in step 2."); return; }
    setErr(null);
    const ends = f.ends_on < f.starts_on ? f.starts_on : f.ends_on;
    await confirmThen([
      ["Name", f.name.trim()],
      ["Dates", fmtDateRange(f.starts_on, ends)],
      ["Venue", f.venue.trim() || "Not set"],
      ["Categories", chosen.map((c) => categoryLabel(c.division, c.level)).join(", ")],
      ["Entry & rules", `${summary} · ${[...new Set(chosen.map((c) => scoringLabel(c.scoring)))].join(" / ")}`],
    ], () => void create(), setErr);
  }

  async function create() {
    setBusy(true);
    setErr(null);
    const { data, error } = await createClient().rpc("create_tournament", {
      p_name: f.name, p_venue: f.venue, p_description: f.description,
      p_starts_on: f.starts_on, p_ends_on: f.ends_on < f.starts_on ? f.starts_on : f.ends_on,
      p_registration_closes_at: f.closes ? new Date(f.closes).toISOString() : (null as unknown as string),
      p_categories: chosen.map(({ division, level, max_teams, entry_fee, scoring }) => ({ division, level, max_teams, entry_fee, scoring })),
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.push(`/host/t/${data}`);
  }

  const fees = [...new Set(chosen.map((c) => c.entry_fee))];
  const summary = chosen.length
    ? `${plural(chosen.length, "category", "categories")} · ${fees.length === 1 ? (fees[0] ? `₹${fees[0]} per team` : "free entry") : "fees vary"}`
    : "No categories picked yet";

  return (
    <form onSubmit={submit} className="space-y-5">
      {err && <Notice tone="danger">{err}</Notice>}

      {/* 1 · event */}
      <Card className="space-y-4 p-5 md:p-6">
        <Step n={1} title="The event" />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Tournament name">
            <input className={inputCls} required minLength={3} maxLength={100} value={f.name} placeholder="Gachibowli Monthly Open"
              onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Venue">
            <input className={inputCls} maxLength={120} value={f.venue} placeholder="Club name, area"
              onChange={(e) => setF({ ...f, venue: e.target.value })} />
          </Field>
          <Field label="Start date">
            <input type="date" className={inputCls} required value={f.starts_on}
              onChange={(e) => setF({ ...f, starts_on: e.target.value, ends_on: e.target.value > f.ends_on ? e.target.value : f.ends_on })} />
          </Field>
          <Field label="End date">
            <input type="date" className={inputCls} required min={f.starts_on} value={f.ends_on}
              onChange={(e) => setF({ ...f, ends_on: e.target.value })} />
          </Field>
        </div>
        {!showMore ? (
          <button type="button" onClick={() => setShowMore(true)} className="text-sm font-semibold text-brand hover:underline">
            + Registration deadline and details for players (optional)
          </button>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Registration closes" hint="Leave empty to close it yourself.">
              <input type="datetime-local" className={inputCls} value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} />
            </Field>
            <Field label="Details for players" hint="Format, what's included, contact.">
              <textarea className={cx(inputCls, "min-h-24")} maxLength={4000} value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Card>

      {/* 2 · categories */}
      <Card className="space-y-4 p-5 md:p-6">
        <Step n={2} title="Categories" sub="Tap every category you're running." />
        <div>
          <table className="w-full border-separate border-spacing-1.5 text-sm">
            <thead>
              <tr>
                <th className="w-20 sm:w-24" />
                {LEVEL_ORDER.map((l) => <th key={l} className="pb-1 text-center text-xs font-bold uppercase tracking-wide text-ink-3"><span className="sm:hidden">{LEVEL_LABEL[l].slice(0, 3)}</span><span className="hidden sm:inline">{LEVEL_LABEL[l]}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {DIVISIONS.map((d) => (
                <tr key={d}>
                  <th className="pr-2 text-left font-semibold">{DIVISION_LABEL[d]}</th>
                  {LEVEL_ORDER.map((l) => {
                    const k = key(d, l), sel = on.has(k);
                    return (
                      <td key={l}>
                        <button type="button" onClick={() => toggle(k)} aria-pressed={sel}
                          aria-label={`${categoryLabel(d, l)} ${sel ? "on" : "off"}`}
                          className={cx("flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold transition",
                            sel ? "border-brand bg-brand-soft text-brand" : "border-line text-ink-3 hover:border-ink-3 hover:text-ink")}>
                          {sel ? "✓ On" : "Off"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {chosen.length > 0 && (
          <p className="text-sm text-ink-2">{chosen.map((c) => categoryLabel(c.division, c.level)).join(" · ")}</p>
        )}
      </Card>

      {/* 3 · rules */}
      <Card className="space-y-4 p-5 md:p-6">
        <Step n={3} title="Rules for every category" sub="You can change these later." />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Teams per category">
            <input type="number" min={2} max={256} className={cx(inputCls, "score text-lg")} required value={base.max_teams || ""}
              onChange={(e) => setBase({ ...base, max_teams: Number(e.target.value) })} />
          </Field>
          <Field label="Entry fee per team (₹)" hint="0 for a free event.">
            <input type="number" min={0} className={cx(inputCls, "score text-lg")} placeholder="0" value={base.entry_fee || ""}
              onChange={(e) => setBase({ ...base, entry_fee: Number(e.target.value) })} />
          </Field>
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">Match format</p>
          <ScoringEditor value={base.scoring} onChange={(v) => setBase({ ...base, scoring: v })} compact />
        </div>

        {chosen.length > 1 && (
          <div className="border-t border-line pt-4">
            <button type="button" onClick={() => setShowCustom((x) => !x)} className="text-sm font-semibold text-brand hover:underline">
              {showCustom ? "− Hide" : "+"} Different rules for one category
            </button>
            {showCustom && (
              <div className="mt-3 space-y-2">
                {chosen.map((c) => (
                  <details key={c.k} className="rounded-xl border border-line px-4 py-3">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold">
                      {categoryLabel(c.division, c.level)}
                      <span className="text-xs font-normal text-ink-3">
                        {c.max_teams} teams · {c.entry_fee ? `₹${c.entry_fee}` : "free"} · {scoringLabel(c.scoring)}
                      </span>
                    </summary>
                    <div className="mt-3 space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Teams"><input type="number" min={2} max={256} className={inputCls} required value={c.max_teams || ""}
                          onChange={(e) => setOne(c.k, { max_teams: Number(e.target.value) })} /></Field>
                        <Field label="Fee (₹)"><input type="number" min={0} className={inputCls} placeholder="0" value={c.entry_fee || ""}
                          onChange={(e) => setOne(c.k, { entry_fee: Number(e.target.value) })} /></Field>
                      </div>
                      <ScoringEditor value={c.scoring} onChange={(v) => setOne(c.k, { scoring: v })} compact />
                      {custom[c.k] && (
                        <button type="button" className="text-xs font-semibold text-ink-3 hover:text-ink"
                          onClick={() => setCustom((x) => { const n = { ...x }; delete n[c.k]; return n; })}>Use the rules for every category</button>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Phones: one-line summary above a full-width button; wider screens: side by side. */}
      <div className="sticky bottom-20 z-10 flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3 shadow-lg md:bottom-4 md:flex-row md:items-center md:gap-3 md:p-4">
        <div className="min-w-0 md:flex-1">
          <p className="truncate text-sm font-semibold md:text-base">{f.name.trim() || "New tournament"}</p>
          <p className="truncate text-xs text-ink-2 md:text-sm">{summary} · saved as a private draft</p>
        </div>
        <Button type="submit" className="w-full md:w-auto" disabled={busy || checking || !chosen.length}>{busy ? "Creating…" : checking ? "Checking…" : "Create draft"}</Button>
      </div>
      {dialog}
    </form>
  );
}

function Step({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="score grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-lg font-bold text-bg">{n}</span>
      <div>
        <p className="text-[17px] font-bold">{title}</p>
        {sub && <p className="text-sm text-ink-2">{sub}</p>}
      </div>
    </div>
  );
}
