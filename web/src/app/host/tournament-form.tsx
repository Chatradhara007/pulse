"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { DIVISION_LABEL, type Division, DIVISIONS, type Level, LEVEL_LABEL, LEVEL_ORDER } from "@/lib/format";
import { ScoringEditor } from "@/components/scoring-editor";
import type { Scoring } from "@/lib/queries";
import { createClient } from "@/lib/supabase/client";

type CatDraft = { on: boolean; max_teams: number; entry_fee: number; scoring: Scoring };
const key = (d: Division, l: Level) => `${d}:${l}`;

export function TournamentForm() {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ name: "", venue: "", description: "", starts_on: today, ends_on: today, closes: "" });
  const [cats, setCats] = useState<Record<string, CatDraft>>(() => {
    const o: Record<string, CatDraft> = {};
    for (const d of DIVISIONS) for (const l of LEVEL_ORDER) o[key(d, l)] = { on: d === "MD", max_teams: 16, entry_fee: 0, scoring: "bo3" };
    return o;
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = Object.entries(cats).filter(([, c]) => c.on).map(([k, c]) => {
      const [division, level] = k.split(":") as [Division, Level];
      return { division, level, max_teams: c.max_teams, entry_fee: c.entry_fee, scoring: c.scoring };
    });
    if (!chosen.length) { setErr("Pick at least one category."); return; }
    setBusy(true);
    setErr(null);
    const { data, error } = await createClient().rpc("create_tournament", {
      p_name: f.name, p_venue: f.venue, p_description: f.description,
      p_starts_on: f.starts_on, p_ends_on: f.ends_on < f.starts_on ? f.starts_on : f.ends_on,
      p_registration_closes_at: f.closes ? new Date(f.closes).toISOString() : (null as unknown as string),
      p_categories: chosen,
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.push(`/host/t/${data}`);
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      {err && <Notice tone="danger">{err}</Notice>}
      <Card className="space-y-4 p-5">
        <Field label="Name"><input className={inputCls} required minLength={3} maxLength={100} value={f.name}
          placeholder="e.g. Gachibowli Monthly Open" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Venue"><input className={inputCls} maxLength={120} value={f.venue}
          placeholder="Club, area" onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts"><input type="date" className={inputCls} required value={f.starts_on}
            onChange={(e) => setF({ ...f, starts_on: e.target.value, ends_on: e.target.value > f.ends_on ? e.target.value : f.ends_on })} /></Field>
          <Field label="Ends"><input type="date" className={inputCls} required min={f.starts_on} value={f.ends_on}
            onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
        </div>
        <Field label="Registration closes" hint="Optional. Leave empty to close it by hand.">
          <input type="datetime-local" className={inputCls} value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} />
        </Field>
        <Field label="Details for players" hint="Format, what's included, rules, contact.">
          <textarea className={cx(inputCls, "min-h-28")} maxLength={4000} value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
      </Card>

      <Card className="space-y-4 p-5">
        <div>
          <p className="font-bold">Categories</p>
          <p className="text-sm text-ink-2">Players only see the categories their rating allows.</p>
        </div>
        {DIVISIONS.map((d) => (
          <div key={d} className="space-y-2">
            <p className="text-sm font-bold uppercase tracking-wide text-ink-3">{DIVISION_LABEL[d]}</p>
            {LEVEL_ORDER.map((l) => {
              const c = cats[key(d, l)]!;
              const set = (patch: Partial<CatDraft>) => setCats({ ...cats, [key(d, l)]: { ...c, ...patch } });
              return (
                <div key={l} className={cx("flex flex-wrap items-center gap-3 rounded-xl border p-3", c.on ? "border-brand bg-brand-soft/40" : "border-line")}>
                  <label className="flex min-w-28 flex-1 items-center gap-2 font-semibold">
                    <input type="checkbox" checked={c.on} onChange={(e) => set({ on: e.target.checked })} className="h-5 w-5 accent-[var(--brand)]" />
                    {LEVEL_LABEL[l]}
                  </label>
                  {c.on && (
                    <>
                      <label className="flex items-center gap-1.5 text-sm">Teams
                        <input type="number" min={2} max={256} value={c.max_teams} onChange={(e) => set({ max_teams: Number(e.target.value) })}
                          className="w-20 rounded-lg border border-line bg-surface px-2 py-1.5" />
                      </label>
                      <label className="flex items-center gap-1.5 text-sm">Fee ₹
                        <input type="number" min={0} step={100} value={c.entry_fee} onChange={(e) => set({ entry_fee: Number(e.target.value) })}
                          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5" />
                      </label>
                      <div className="w-full"><ScoringEditor value={c.scoring} onChange={(v) => set({ scoring: v })} compact /></div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </Card>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? "Creating…" : "Create tournament"}</Button>
    </form>
  );
}
