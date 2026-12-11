"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCreateConfirm } from "@/components/create-confirm";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { DIVISION_LABEL, type Division, fmtDateRange, type Level, LEVEL_LABEL } from "@/lib/format";
import { pbJson, pbLabel, pbRules, presetsFor, type PbSystem } from "@/lib/pickleball";
import { createClient } from "@/lib/supabase/client";

type Format = "groups_knockout" | "knockout" | "round_robin" | "knockout_plate" | "double_elim" | "americano" | "mexicano" | "ladder" | "league";
type Cat = {
  division: Division; level: Level; format: Format; pool: string; ko: string; final: string; max_teams: number; entry_fee: number;
  social_courts: number; ladder_range: number; ladder_days: number; league_rubbers: string[]; league_deciders: boolean; league_min_apps: number;
};

const FORMAT_LABEL: Record<Format, string> = {
  groups_knockout: "Pools of 4, top 2 to a knockout",
  knockout: "Straight knockout",
  knockout_plate: "Knockout with a plate (first-round losers play on)",
  double_elim: "Double elimination (out after two losses)",
  round_robin: "Round robin (everyone plays everyone)",
  americano: "Americano (new partner every round)",
  mexicano: "Mexicano (partners by standings)",
  ladder: "Ladder (challenge players above you)",
  league: "Team league (squads, ties of 5 rubbers)",
};
const FORMAT_HELP: Partial<Record<Format, string>> = {
  knockout_plate: "Everyone gets at least two matches: first-round losers drop into a plate knockout.",
  double_elim: "Lose once and you drop to the losers' bracket. If the losers' champion wins the grand final, a decider is played.",
  americano: "Individual sign-up. Each round you partner someone new; your points add up on a single table.",
  mexicano: "Individual sign-up. Round 1 is random, then 1st + 4th play 2nd + 3rd on each court so games stay close.",
  ladder: "Runs over weeks. New players join at the bottom; win a challenge and you take the place.",
  league: "You make squads; each tie is a set of singles and doubles rubbers, 3 points for a tie won.",
};
const DIVS: Division[] = ["MD", "WD", "XD", "OD", "MS", "WS"];
const LEVELS: Level[] = ["beginner", "medium", "pro"];
const RUBBERS = ["MS", "WS", "MD", "WD", "XD"];
const singlesDiv = (d: Division) => d === "MS" || d === "WS";
const divName = (d: Division) => (singlesDiv(d) ? DIVISION_LABEL[d] : `${DIVISION_LABEL[d]} doubles`);
type GameSport = "pickleball" | "badminton";
/** Formats the database accepts for a division (categories_sport_guard). */
function formatsFor(d: Division, system: PbSystem, sport: GameSport = "pickleball"): Format[] {
  const all: Format[] = ["groups_knockout", "knockout", "knockout_plate", "double_elim", "round_robin"];
  const ok = all.filter((f) => !(sport === "pickleball" && f === "double_elim" && system === "rally" && !singlesDiv(d)));
  if (sport === "pickleball" && ["OD", "MD", "WD"].includes(d)) ok.push("americano", "mexicano");
  if (singlesDiv(d)) ok.push("ladder");
  if (d === "OD") ok.push("league");
  return ok;
}
const individual = (c: Cat) => singlesDiv(c.division) || ["americano", "mexicano", "ladder"].includes(c.format);
const usesKo = (f: Format) => ["groups_knockout", "knockout", "knockout_plate", "double_elim"].includes(f);
const usesPool = (f: Format) => ["groups_knockout", "round_robin", "americano", "mexicano", "ladder", "league"].includes(f);
const blank = (d: Division = "OD", l: Level = "medium", sport: GameSport = "pickleball"): Cat =>
  ({ division: d, level: l, format: "groups_knockout",
     pool: sport === "badminton" ? "bd_1_21" : "pb_1_15", ko: sport === "badminton" ? "bd_bo3_21" : "pb_bo3_11", final: "", max_teams: 16, entry_fee: 0,
     social_courts: 0, ladder_range: 3, ladder_days: 7, league_rubbers: [...RUBBERS], league_deciders: sport === "pickleball", league_min_apps: 0 });

/** Apply the event-wide optional rules to one preset: shorter deciding game, hard cap.
 *  Badminton presets already carry the BWF cap (30 at 29-all) and take no options. */
function withOptions(preset: string, decider: boolean, cap: boolean) {
  const r = pbRules(preset);
  if (r.sport === "badminton") return pbJson(r);
  return pbJson({ ...r, decider_points: decider && r.best_of > 1 ? Math.min(9, r.points - 2) : 0, cap: cap ? r.points + 4 : 0 });
}

/** New pickleball or badminton event. Both are game-scored; badminton is always rally scoring. */
export function PickleballForm({ sport = "pickleball" }: { sport?: GameSport }) {
  const bd = sport === "badminton";
  const presets = presetsFor(sport);
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ name: "", venue: "", description: "", starts_on: today, ends_on: today, closes: "" });
  const [system, setSystem] = useState<PbSystem>(bd ? "rally" : "sideout");
  const [cats, setCats] = useState<Cat[]>(bd ? [blank("MS", "medium", sport), blank("XD", "medium", sport)] : [blank("MD"), blank("XD")]);
  const [decider, setDecider] = useState(false);
  const [cap, setCap] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirmThen, dialog, checking } = useCreateConfirm();
  const set = (i: number, v: Partial<Cat>) => setCats(cats.map((c, j) => {
    if (j !== i) return c;
    const n = { ...c, ...v };
    if (!formatsFor(n.division, system, sport).includes(n.format)) n.format = formatsFor(n.division, system, sport)[0]!;
    if ((n.format === "americano" || n.format === "mexicano") && !v.pool && c.format !== n.format) n.pool = "pb_1_21";
    if (n.format === "ladder" && c.format !== "ladder") n.pool = bd ? "bd_bo3_21" : "pb_bo3_11";
    if (n.format === "league" && c.format !== "league") n.pool = bd ? "bd_bo3_21" : "pb_bo3_11";
    return n;
  }));
  const pickSystem = (s: PbSystem) => {
    setSystem(s);
    setCats(cats.map((c) => (formatsFor(c.division, s, sport).includes(c.format) ? c : { ...c, format: formatsFor(c.division, s, sport)[0]! })));
  };
  const dupes = new Set(cats.map((c) => `${c.division}:${c.level}`)).size !== cats.length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!cats.length) { setErr("Add at least one category."); return; }
    if (dupes) { setErr("Each category (e.g. Mixed doubles · Intermediate) can only be added once."); return; }
    if (cats.some((c) => c.format === "league" && !c.league_rubbers.length)) { setErr("A league tie needs at least one rubber."); return; }
    setErr(null);
    // Plan hosts see a final summary popup first (create-confirm.tsx); admins and admin-granted hosts don't.
    const fees = [...new Set(cats.map((c) => c.entry_fee))];
    await confirmThen([
      ["Sport", bd ? "Badminton" : `Pickleball · ${system === "rally" ? "rally" : "side-out"} scoring`],
      ["Name", f.name.trim()],
      ["Dates", fmtDateRange(f.starts_on, f.ends_on < f.starts_on ? f.starts_on : f.ends_on)],
      ["Venue", f.venue.trim() || "Not set"],
      ["Categories", cats.map((c) => `${divName(c.division)} · ${LEVEL_LABEL[c.level]} (${FORMAT_LABEL[c.format]})`).join("; ")],
      ["Entry", fees.length === 1 ? (fees[0] ? `₹${fees[0]} per entry` : "Free entry") : "Fees vary by category"],
    ], () => void create(), setErr);
  }

  async function create() {
    setBusy(true); setErr(null);
    const payload = cats.map((c) => ({
      division: c.division, level: c.level, format: c.format, max_teams: c.max_teams, entry_fee: c.entry_fee,
      scoring: withOptions(usesPool(c.format) ? c.pool : c.ko, decider, cap),
      knockout_scoring: c.format === "groups_knockout" ? withOptions(c.ko, decider, cap) : null,
      final_scoring: usesKo(c.format) && c.final ? withOptions(c.final, decider, cap) : null,
      social_courts: c.social_courts > 0 ? c.social_courts : null,
      ladder_range: c.ladder_range, ladder_days: c.ladder_days,
      league_rubbers: RUBBERS.filter((r) => c.league_rubbers.includes(r)), league_deciders: !bd && c.league_deciders, league_min_apps: c.league_min_apps,
    }));
    const common = {
      p_name: f.name, p_venue: f.venue, p_description: f.description,
      p_starts_on: f.starts_on, p_ends_on: f.ends_on < f.starts_on ? f.starts_on : f.ends_on,
      p_registration_closes_at: f.closes ? new Date(f.closes).toISOString() : null,
      p_categories: payload,
    };
    const { data, error } = bd
      ? await createClient().rpc("create_badminton_tournament", common)
      : await createClient().rpc("create_pickleball_tournament", { ...common, p_system: system });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.push(`/host/t/${data}`);
  }

  const presetSelect = (value: string, onChange: (v: string) => void, label: string, allowNone = false) => (
    <Field label={label}>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        {allowNone && <option value="">Same as knockouts</option>}
        {presets.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>
    </Field>
  );

  return (
    <form onSubmit={submit} className="flex flex-wrap items-start gap-5">
      <div className="min-w-0 flex-[999_1_520px] space-y-5">
        {err && <Notice tone="danger">{err}</Notice>}
        <Card className="space-y-4 p-5">
          <p className="text-[17px] font-bold">Event details</p>
          <Field label="Name"><input className={inputCls} required minLength={3} maxLength={100} value={f.name}
            placeholder={bd ? "e.g. Hyderabad Badminton Open" : "e.g. Hyderabad Pickleball Open"} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Venue"><input className={inputCls} maxLength={120} value={f.venue} placeholder="Club, area"
            onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts"><input type="date" className={inputCls} required value={f.starts_on}
              onChange={(e) => setF({ ...f, starts_on: e.target.value, ends_on: e.target.value > f.ends_on ? e.target.value : f.ends_on })} /></Field>
            <Field label="Ends"><input type="date" className={inputCls} required value={f.ends_on} min={f.starts_on}
              onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
          </div>
          <Field label="Registration closes (optional)"><input type="datetime-local" className={inputCls} value={f.closes}
            onChange={(e) => setF({ ...f, closes: e.target.value })} /></Field>
          <Field label="About the event (optional)"><textarea className={cx(inputCls, "min-h-20")} maxLength={4000} value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        </Card>

        {bd ? (
          <Card className="space-y-2 p-5">
            <p className="text-[17px] font-bold">Scoring</p>
            <p className="text-sm text-ink-2">Rally scoring under the BWF Laws: every rally scores, the rally winner serves, a game is won by 2 with 30 winning at 29-all, and the winner of a game serves first in the next. Intervals at 11 and 2 minutes between games.</p>
          </Card>
        ) : (
        <Card className="space-y-3 p-5">
          <p className="text-[17px] font-bold">Scoring system</p>
          <div className="flex flex-wrap gap-2">
            {([["sideout", "Side-out scoring (standard)"], ["rally", "Rally scoring"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={system === k} onClick={() => pickSystem(k)}
                className={cx("min-h-11 rounded-[10px] border px-4 text-sm font-semibold", system === k ? "border-ink bg-ink text-bg" : "border-line")}>{label}</button>
            ))}
          </div>
          <p className="text-sm text-ink-2">
            {system === "rally"
              ? "Every rally scores a point, so match length is predictable. Not allowed in double-elimination doubles or sanctioned championships. Best of 3 to 15 suits rally events."
              : "Only the serving side scores. The score is called serving · receiving · server number, and each game opens 0-0-2."}
          </p>
          <p className="text-xs text-warn">Locked once entries open, and the same on every court and round.</p>
        </Card>
        )}

        <Card className="space-y-4 p-5">
          <div className="space-y-1">
            <p className="text-[17px] font-bold">Categories</p>
            <p className="text-sm text-ink-2">{bd ? "Singles, doubles and mixed." : "Doubles, singles and social formats."} A player can enter several categories but not two levels of the same one.</p>
          </div>
          {cats.map((c, i) => (
            <div key={i} className="space-y-3 rounded-xl border border-line bg-surface-2/40 p-4">
              <div className="flex items-center gap-2">
                <p className="flex-1 font-semibold">{divName(c.division)} · {LEVEL_LABEL[c.level]}</p>
                {cats.length > 1 && <button type="button" className="text-sm text-ink-3 hover:text-danger" onClick={() => setCats(cats.filter((_, j) => j !== i))}>Remove</button>}
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="Category">
                  <select className={inputCls} value={c.division} onChange={(e) => set(i, { division: e.target.value as Division })}>
                    {DIVS.map((d) => <option key={d} value={d}>{divName(d)}</option>)}
                  </select>
                </Field>
                <Field label="Level">
                  <select className={inputCls} value={c.level} onChange={(e) => set(i, { level: e.target.value as Level })}>
                    {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                  </select>
                </Field>
                <Field label="Format">
                  <select className={inputCls} value={c.format} onChange={(e) => set(i, { format: e.target.value as Format })}>
                    {formatsFor(c.division, system, sport).map((k) => <option key={k} value={k}>{FORMAT_LABEL[k]}</option>)}
                  </select>
                </Field>
                {usesPool(c.format) && presetSelect(c.pool, (v) => set(i, { pool: v }),
                  c.format === "groups_knockout" ? "Pool matches" : c.format === "league" ? "Each rubber" : c.format === "ladder" ? "Challenge matches" : c.format === "round_robin" ? "Matches" : "Each game")}
                {usesKo(c.format) && presetSelect(c.ko, (v) => set(i, { ko: v }), "Knockout matches")}
                {usesKo(c.format) && presetSelect(c.final, (v) => set(i, { final: v }), "Final", true)}
                {c.format !== "league" && (
                  <Field label={individual(c) ? "Max players" : "Max teams"}><input type="number" min={2} max={256} className={inputCls} required value={c.max_teams || ""}
                    onChange={(e) => set(i, { max_teams: Math.min(256, Number(e.target.value) || 0) })} /></Field>
                )}
                {c.format !== "league" && (
                  <Field label={individual(c) ? "Entry fee (₹ per player)" : "Entry fee (₹ per team)"}><input type="number" min={0} className={inputCls} placeholder="0" value={c.entry_fee || ""}
                    onChange={(e) => set(i, { entry_fee: Math.max(0, Number(e.target.value) || 0) })} /></Field>
                )}
                {(c.format === "americano" || c.format === "mexicano") && (
                  <Field label="Courts (0 = as many as needed)"><input type="number" min={0} max={40} className={inputCls} value={c.social_courts}
                    onChange={(e) => set(i, { social_courts: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} /></Field>
                )}
                {c.format === "ladder" && <>
                  <Field label="Challenge up to (places above)"><input type="number" min={1} max={10} className={inputCls} value={c.ladder_range}
                    onChange={(e) => set(i, { ladder_range: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} /></Field>
                  <Field label="Days to reply"><input type="number" min={1} max={30} className={inputCls} value={c.ladder_days}
                    onChange={(e) => set(i, { ladder_days: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} /></Field>
                </>}
                {c.format === "league" && <>
                  <Field label="Rubbers played before a player can be in a decider (0 = any)"><input type="number" min={0} max={20} className={inputCls} value={c.league_min_apps}
                    onChange={(e) => set(i, { league_min_apps: Math.max(0, Math.min(20, Number(e.target.value) || 0)) })} /></Field>
                  {!bd && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={c.league_deciders}
                    onChange={(e) => set(i, { league_deciders: e.target.checked })} /> Drawn ties go to a deciding game</label>}
                </>}
              </div>
              {c.format === "league" && (
                <div className="flex flex-wrap gap-2 text-sm">
                  <span className="text-ink-2">Rubbers in each tie:</span>
                  {RUBBERS.map((r) => (
                    <label key={r} className="flex items-center gap-1.5"><input type="checkbox" checked={c.league_rubbers.includes(r)}
                      onChange={(e) => set(i, { league_rubbers: e.target.checked ? [...c.league_rubbers, r] : c.league_rubbers.filter((x) => x !== r) })} />
                      {DIVISION_LABEL[r as Division] + (r.endsWith("S") ? "" : " doubles")}</label>
                  ))}
                </div>
              )}
              {FORMAT_HELP[c.format] && <p className="text-xs text-ink-3">{FORMAT_HELP[c.format]}</p>}
            </div>
          ))}
          {dupes && <Notice>Two rows are the same category and level. Change one.</Notice>}
          <Button type="button" variant="secondary" onClick={() => setCats([...cats, blank("OD", "medium", sport)])}>+ Add a category</Button>
        </Card>

        {!bd && (
        <Card className="divide-y divide-line px-5">
          <p className="py-4 text-[17px] font-bold">Optional rules</p>
          {([
            [decider, setDecider, "Shorter deciding game", "In best-of-3 and best-of-5 matches, the last game goes to 9 (win by 2)."],
            [cap, setCap, "Hard cap", "Games to 11 end at 15 (to 15 at 19, to 21 at 25), whatever the margin."],
          ] as const).map(([on, setOn, title, sub]) => (
            <label key={title} className="flex cursor-pointer items-center gap-4 py-3.5">
              <span className="flex-1"><b className="block">{title}</b><span className="text-sm text-ink-2">{sub}</span></span>
              <input type="checkbox" className="h-6 w-6 accent-[var(--color-brand)]" checked={on} onChange={(e) => setOn(e.target.checked)} />
            </label>
          ))}
        </Card>
        )}

        <div className="flex gap-2">
          <Button type="submit" disabled={busy || checking}>{busy ? "Creating…" : checking ? "Checking…" : "Create tournament"}</Button>
        </div>
      </div>

      <aside className="min-w-0 flex-[1_1_280px] md:sticky md:top-20">
        <Card className="space-y-2 p-5 text-sm">
          <p className="font-bold">Event rules players will see</p>
          {[
            ["Scoring", bd ? "Rally scoring (BWF)" : system === "rally" ? "Rally scoring" : "Side-out scoring"],
            ...cats.slice(0, 3).map((c) => [`${DIVISION_LABEL[c.division]} · ${LEVEL_LABEL[c.level]}`,
              c.format === "groups_knockout" ? `Pools: ${pbLabel(withOptions(c.pool, decider, cap))}. Knockouts: ${pbLabel(withOptions(c.ko, decider, cap))}`
                : `${FORMAT_LABEL[c.format].split(" (")[0]}: ${pbLabel(withOptions(usesPool(c.format) ? c.pool : c.ko, decider, cap))}`]),
            ["Pool ranking", "Wins → head-to-head (2 tied) → points among the tied → pool points → fewest conceded"],
            ...(bd ? [["Service", "Rally winner serves; game winner serves first in the next game"]] : []),
            ["Walkovers", "A win at the minimum margin, left out of point difference"],
            ["Grace period", "10 minutes after the call, then a walkover"],
          ].map(([k, v]) => (
            <div key={k} className="flex gap-3 border-t border-line py-2"><span className="w-28 shrink-0 text-ink-2">{k}</span><span className="font-medium">{v}</span></div>
          ))}
          <p className="pt-1 text-xs text-ink-3">{bd ? "Badminton" : "Pickleball"} results don&apos;t change anyone&apos;s padel rating.</p>
        </Card>
      </aside>
      {dialog}
    </form>
  );
}
