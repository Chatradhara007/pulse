"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cx, Field, inputCls, LiveBadge, Notice, Pill } from "@/components/ui";
import { ScoringEditor } from "@/components/scoring-editor";
import { scoringLabel } from "@/lib/scoring";
import { categoryLabel, fmtTime } from "@/lib/format";
import { type MatchRow, RESULT_LABEL, type Scoring, sideName } from "@/lib/queries";
import { createClient } from "@/lib/supabase/client";
import { useLiveMatches } from "@/lib/use-live-matches";
import { useRpc } from "@/lib/use-rpc";

const small = "rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm";
const ask = (q: string) => {
  const r = window.prompt(q);
  return r && r.trim().length >= 3 ? r.trim() : null;
};

// ── event-level tools ────────────────────────────────────────────────────
export function EventTools({ t }: { t: { id: string; status: string; starts_on: string; ends_on: string; recognised: boolean } }) {
  const { run, busy, error } = useRpc();
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [dates, setDates] = useState({ s: t.starts_on, e: t.ends_on });
  const closed = ["submitted", "cancelled"].includes(t.status);
  if (closed) return null;
  return (
    <div className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      <Card className="space-y-3 p-4">
        <p className="font-semibold">Message all entrants</p>
        <textarea className={cx(inputCls, "min-h-20")} maxLength={1500} placeholder="e.g. Courts 3 and 4 start 30 minutes late because of rain."
          value={msg} onChange={(e) => setMsg(e.target.value)} />
        <div className="flex items-center gap-3">
          <Button disabled={!!busy || msg.trim().length < 3} onClick={async () => {
            const r = await run("message_entrants", { p_tournament: t.id, p_category: null, p_message: msg });
            if (r.ok) { setSent(`Sent to ${r.data} players.`); setMsg(""); }
          }}>Send email</Button>
          {sent && <span className="text-sm text-brand">{sent}</span>}
        </div>
      </Card>
      <Card className="space-y-3 p-4">
        <p className="font-semibold">Move the dates</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Starts"><input type="date" className={inputCls} value={dates.s} onChange={(e) => setDates({ ...dates, s: e.target.value })} /></Field>
          <Field label="Ends"><input type="date" className={inputCls} value={dates.e} min={dates.s} onChange={(e) => setDates({ ...dates, e: e.target.value })} /></Field>
          <Button variant="secondary" disabled={!!busy || (dates.s === t.starts_on && dates.e === t.ends_on)} onClick={() => {
            const reason = ask("Why are the dates changing? Every entrant gets this by email.");
            if (reason) void run("reschedule_tournament", { p_tournament: t.id, p_starts_on: dates.s, p_ends_on: dates.e, p_reason: reason });
          }}>Reschedule & notify</Button>
        </div>
      </Card>
      {!t.recognised && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-ink-2">Cancel the whole tournament. Every entrant is emailed with your reason. This can&apos;t be undone.</p>
          <Button variant="danger" disabled={!!busy} onClick={() => {
            const reason = ask("Cancel this tournament? Type the reason (sent to every entrant):");
            if (reason) void run("cancel_tournament", { p_tournament: t.id, p_reason: reason });
          }}>Cancel tournament</Button>
        </Card>
      )}
    </div>
  );
}

export function CourtsEditor({ tournamentId, courts, streamUrl }: { tournamentId: string; courts: { name: string; stream_url: string | null }[]; streamUrl: string | null }) {
  const { run, busy, error } = useRpc();
  const [list, setList] = useState(courts.length ? courts.map((c) => ({ name: c.name, stream_url: c.stream_url ?? "" })) : [{ name: "Court 1", stream_url: "" }]);
  const [stream, setStream] = useState(streamUrl ?? "");
  const [ok, setOk] = useState(false);
  return (
    <Card className="space-y-3 p-4">
      <p className="font-semibold">Courts & live streams</p>
      <p className="text-xs text-ink-3">Courts are used when the draw is scheduled. Add a YouTube / Instagram live link per court and spectators get a Watch button.</p>
      {list.map((c, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <input className={cx(small, "w-32")} value={c.name} aria-label="Court name"
            onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <input className={cx(small, "min-w-0 flex-1")} placeholder="https://youtube.com/live/…" value={c.stream_url} aria-label="Stream link"
            onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, stream_url: e.target.value } : x)))} />
          <button type="button" className="text-xs text-ink-3 hover:text-danger" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" className="text-sm font-semibold text-brand" onClick={() => setList([...list, { name: `Court ${list.length + 1}`, stream_url: "" }])}>+ Add court</button>
      <Field label="Whole-event stream (optional)">
        <input className={inputCls} placeholder="https://youtube.com/live/…" value={stream} onChange={(e) => setStream(e.target.value)} />
      </Field>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex items-center gap-3">
        <Button disabled={!!busy} onClick={async () => {
          const r = await run("set_courts", { p_tournament: tournamentId, p_courts: list.filter((c) => c.name.trim()), p_stream_url: stream || null });
          setOk(r.ok);
        }}>Save courts</Button>
        {ok && <span className="text-sm text-brand">Saved</span>}
      </div>
    </Card>
  );
}

export type ScorerGrant = { email: string; match_ids: string[]; courts: string[] };
export type ScorableMatch = { id: string; label: string };
type ScorerMode = "court" | "matches" | "all";

/** Volunteers score from their own phone. Best for a busy day: give each one a
 *  COURT. They score whatever match is on it; each match closes when it
 *  finishes and the next one on that court opens by itself. */
export function ScorersEditor({ tournamentId, scorers, matches, courts }: {
  tournamentId: string; scorers: ScorerGrant[]; matches: ScorableMatch[]; courts: string[];
}) {
  const { run, busy, error } = useRpc();
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<ScorerMode>(courts.length ? "court" : "matches");
  const [pickCourts, setPickCourts] = useState<string[]>([]);
  const [pick, setPick] = useState<string[]>([]);
  const label = new Map(matches.map((m) => [m.id, m.label]));
  const flip = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const chosen = mode === "all" || (mode === "court" ? pickCourts.length > 0 : pick.length > 0);
  const canAdd = email.trim() !== "" && chosen;
  const describe = (s: ScorerGrant) => {
    if (!s.match_ids.length && !s.courts.length) return "Every match still to be played";
    const parts: string[] = [];
    if (s.courts.length) parts.push(s.courts.join(", "));
    const left = s.match_ids.filter((id) => label.has(id));
    if (left.length) parts.push(left.map((id) => label.get(id)).join(" · "));
    else if (s.match_ids.length && !s.courts.length) parts.push("All assigned matches are finished: no access");
    return parts.join(" · ");
  };
  const tabs: [ScorerMode, string][] = [["court", "By court"], ["matches", "Pick matches"], ["all", "Every match"]];
  return (
    <Card className="space-y-3 p-4">
      <p className="font-semibold">Scorers</p>
      <p className="text-xs text-ink-3">Let volunteers or referees score from their own phone. They sign in with Google using exactly this Gmail. Scoring opens when the tournament is Live, and access to each match ends the moment it finishes. Only you can correct a finished match.</p>
      <ul className="space-y-2 text-sm">
        {scorers.map((s) => (
          <li key={s.email} className="flex items-start justify-between gap-2">
            <span className="min-w-0">
              <span className="block font-semibold">{s.email}</span>
              <span className="block text-xs text-ink-3">{describe(s)}</span>
            </span>
            <button type="button" className="shrink-0 text-xs text-ink-3 hover:text-danger" disabled={!!busy}
              onClick={() => void run("revoke_scorer", { p_tournament: tournamentId, p_email: s.email })}>Remove</button>
          </li>
        ))}
        {!scorers.length && <li className="text-ink-3">Only you can score right now.</li>}
      </ul>
      <form className="space-y-2" onSubmit={async (e) => {
        e.preventDefault();
        if (!canAdd) return;
        const r = await run("grant_scorer", {
          p_tournament: tournamentId, p_email: email.trim(),
          p_match_ids: mode === "matches" ? pick : [], p_courts: mode === "court" ? pickCourts : [],
        });
        if (r.ok) { setEmail(""); setPick([]); setPickCourts([]); }
      }}>
        <input type="email" required className={cx(small, "w-full")} placeholder="volunteer@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {tabs.map(([k, t]) => (
            <button key={k} type="button" onClick={() => setMode(k)}
              className={cx("rounded-full px-3 py-1 text-xs font-semibold", mode === k ? "bg-ink text-bg" : "border border-line text-ink-2")}>{t}</button>
          ))}
        </div>
        {mode === "court" && (
          <div className="space-y-1 rounded-lg border border-line p-2 text-sm">
            {courts.map((c) => (
              <label key={c} className="flex items-center gap-2">
                <input type="checkbox" checked={pickCourts.includes(c)} onChange={() => setPickCourts((p) => flip(p, c))} />
                <span>{c}</span>
              </label>
            ))}
            {!courts.length && <p className="text-xs text-ink-3">No courts yet. Add them under &ldquo;Courts &amp; live streams&rdquo;, and set each match&apos;s court.</p>}
            <p className="text-xs text-ink-3">They score whatever match is on this court, one after another. Matches with no court aren&apos;t included.</p>
          </div>
        )}
        {mode === "matches" && (
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line p-2 text-sm">
            {matches.map((m) => (
              <label key={m.id} className="flex items-center gap-2">
                <input type="checkbox" checked={pick.includes(m.id)} onChange={() => setPick((p) => flip(p, m.id))} />
                <span className="min-w-0 truncate">{m.label}</span>
              </label>
            ))}
            {!matches.length && <p className="text-xs text-ink-3">No matches to score yet. Publish a draw or add matches first.</p>}
          </div>
        )}
        {mode === "all" && <p className="text-xs text-ink-3">They can score any match still to be played, on any court, including matches added later.</p>}
        <p className="text-xs text-ink-3">Adding the same Gmail again replaces what they can score.</p>
        <Button type="submit" variant="secondary" disabled={!!busy || !canAdd}>
          {mode === "all" ? "Add scorer for every match"
            : mode === "court" ? `Add scorer for ${pickCourts.length ? pickCourts.join(" + ") : "a court"}`
            : `Add scorer for ${pick.length} match${pick.length === 1 ? "" : "es"}`}
        </Button>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}
    </Card>
  );
}

// ── entrants ─────────────────────────────────────────────────────────────
export type Found = { player_id: string; full_name: string; gender: "M" | "F"; city: string; rating: number | null; has_account: boolean };

/** Search every PULSE player (this event's entrants first). Anyone new is typed in
 *  by name and created on the spot: no account or sign-in needed. */
export function PlayerPicker({ tournamentId, division, onPick, placeholder }: {
  tournamentId: string; division: "MD" | "WD" | "XD" | "OD" | "MS" | "WS"; onPick: (p: Found) => void; placeholder: string;
}) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Found[]>([]);
  const [picked, setPicked] = useState(false);
  const { run, busy, error } = useRpc();
  const supabase = useMemo(() => createClient(), []);
  const name = q.trim();
  const genders: ("M" | "F")[] = division === "MD" || division === "MS" ? ["M"] : division === "WD" || division === "WS" ? ["F"] : ["M", "F"];
  const create = async (g: "M" | "F") => {
    const r = await run("host_create_player", { p_full_name: name, p_gender: g, p_phone: null }, { refresh: false });
    if (r.ok) {
      onPick({ player_id: r.data as string, full_name: name, gender: g, city: "Hyderabad", rating: null, has_account: false });
      setPicked(true); setRes([]);
    }
  };
  return (
    <div className="space-y-1">
      <input className={cx(small, "w-full")} placeholder={placeholder} value={q} onChange={async (e) => {
        setQ(e.target.value); setPicked(false);
        if (e.target.value.trim().length < 2) { setRes([]); return; }
        const { data } = await supabase.rpc("host_search_players", { p_tournament: tournamentId, p_query: e.target.value });
        setRes((data ?? []) as Found[]);
      }} />
      {!picked && name.length >= 2 && (
        <ul className="max-h-56 overflow-y-auto rounded-lg border border-line bg-surface text-sm">
          {res.map((p) => (
            <li key={p.player_id}>
              <button type="button" className="flex w-full justify-between gap-2 px-3 py-2 text-left hover:bg-surface-2"
                onClick={() => { onPick(p); setQ(p.full_name); setPicked(true); setRes([]); }}>
                <span>{p.full_name} <span className="text-ink-3">{p.gender === "M" ? "M" : "F"} · {p.player_id}</span></span>
                <span className="tabular text-ink-3">{p.rating ? Number(p.rating).toFixed(2) : "unrated"}</span>
              </button>
            </li>
          ))}
          {!res.length && <li className="px-3 py-2 text-xs text-ink-3">No PULSE player matches. Check the spelling before adding someone new.</li>}
          {genders.map((g) => (
            <li key={g} className="border-t border-line">
              <button type="button" disabled={!!busy} className="w-full px-3 py-2 text-left font-semibold text-brand hover:bg-surface-2"
                onClick={() => void create(g)}>
                + Add &ldquo;{name}&rdquo; as a new player{genders.length > 1 ? (g === "M" ? " (man)" : " (woman)") : ""}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function AddTeam({ tournamentId, categoryId, division }: { tournamentId: string; categoryId: string; division: "MD" | "WD" | "XD" | "OD" | "MS" | "WS" }) {
  const { run, busy, error, setError } = useRpc();
  const [open, setOpen] = useState(false);
  const [p1, setP1] = useState<Found | null>(null);
  const [p2, setP2] = useState<Found | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!open) return <button type="button" className="text-sm font-semibold text-brand" onClick={() => setOpen(true)}>+ Add a team (walk-in / phone entry)</button>;
  return (
    <div className="space-y-3 rounded-xl bg-surface-2 p-3 text-sm">
      <p className="text-xs text-ink-3">Search every PULSE player first, so returning players keep one profile and one rating. Only if they aren't found, type their full name and add them as a new player. The rating and gender rules still apply. If the category is full the team goes on the waiting list.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <PlayerPicker key={`1-${done}`} tournamentId={tournamentId} division={division} placeholder="Player 1: name" onPick={setP1} />
        <PlayerPicker key={`2-${done}`} tournamentId={tournamentId} division={division} placeholder="Player 2: name" onPick={setP2} />
      </div>
      {error && <p className="text-danger">{error}</p>}
      {done && <p className="text-brand">{done}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => { setOpen(false); setError(null); }}>Close</Button>
        <Button disabled={!p1 || !p2 || !!busy} onClick={async () => {
          const r = await run("host_add_team", { p_category: categoryId, p_player_1: p1!.player_id, p_player_2: p2!.player_id, p_reason: "added by host" });
          if (r.ok) { setDone(`${p1!.full_name} & ${p2!.full_name} added.`); setP1(null); setP2(null); }
        }}>Add team</Button>
      </div>
    </div>
  );
}

export function ReplacePlayer({ tournamentId, entryId, division, players }: { tournamentId: string; entryId: string; division: "MD" | "WD" | "XD" | "OD" | "MS" | "WS"; players: { id: string; name: string }[] }) {
  const { run, busy, error } = useRpc();
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState(players[0]?.id ?? "");
  const [inP, setIn] = useState<Found | null>(null);
  if (!open) return <button type="button" className="text-xs font-semibold text-ink-3 hover:text-brand" onClick={() => setOpen(true)}>Replace player</button>;
  return (
    <div className="w-full space-y-2 rounded-lg bg-surface-2 p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span>Replace</span>
        <select className={small} value={out} onChange={(e) => setOut(e.target.value)}>
          {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span>with</span>
        <div className="min-w-48 flex-1"><PlayerPicker tournamentId={tournamentId} division={division} placeholder="registered player, or type a new name" onPick={setIn} /></div>
      </div>
      {error && <p className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button disabled={!inP || !!busy} onClick={async () => {
          const reason = ask("Why? (e.g. injured, didn't arrive). Kept in the log.");
          if (reason) { const r = await run("host_replace_player", { p_entry: entryId, p_out: out, p_in: inP!.player_id, p_reason: reason }); if (r.ok) setOpen(false); }
        }}>Replace</Button>
      </div>
    </div>
  );
}

export function ScoringSelect({ categoryId, scoring, locked, isAdmin }: { categoryId: string; scoring: Scoring; locked: boolean; isAdmin?: boolean }) {
  const { run, busy, error } = useRpc();
  const [draft, setDraft] = useState(scoring);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  if (locked && !isAdmin) {
    return <span className="text-xs text-ink-3">{scoringLabel(scoring)} · change it under Match settings → Match formats</span>;
  }
  if (!open) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-2">{scoringLabel(scoring)}</span>
        <button className="font-semibold text-brand" onClick={() => setOpen(true)}>Edit scoring rules</button>
      </span>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-xl border border-line p-3">
      <ScoringEditor value={draft} onChange={setDraft} disabled={!!busy} />
      {locked && (
        <input className={inputCls} placeholder="Reason for changing the rules after play started (required)" value={reason}
          onChange={(e) => setReason(e.target.value)} />
      )}
      <div className="flex items-center gap-2">
        <Button disabled={!!busy || draft === scoring || (locked && !reason.trim())} onClick={async () => {
          const r = await run("set_category_scoring", { p_category: categoryId, p_scoring: draft, p_reason: locked ? reason : null });
          if (r.ok) setOpen(false);
        }}>Save rules</Button>
        <Button variant="secondary" onClick={() => { setDraft(scoring); setOpen(false); }}>Cancel</Button>
        {error && <span className="text-xs text-danger">{error}</span>}
      </div>
    </div>
  );
}

// ── match format: settings per category, changeable mid-tournament ───────
type FormatCat = { id: string; name: string; group: Scoring; knockout: Scoring | null; semi: Scoring | null; final: Scoring | null };

export function FormatSettings({ categories }: { categories: FormatCat[] }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-xl font-bold">Match formats</h2>
        <p className="max-w-2xl text-[15px] text-ink-2">Change any stage&apos;s rules, even mid-tournament. Matches that haven&apos;t started switch to the new rules; live and finished matches keep theirs, so no score changes.</p>
      </div>
      <div className="space-y-3">
        {categories.map((c) => <FormatRow key={c.id} c={c} />)}
      </div>
    </div>
  );
}

function FormatRow({ c }: { c: FormatCat }) {
  const { run, busy, error } = useRpc();
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<Scoring>(c.group);
  const [ko, setKo] = useState<Scoring | null>(c.knockout);
  const [sf, setSf] = useState<Scoring | null>(c.semi);
  const [fi, setFi] = useState<Scoring | null>(c.final);
  const [done, setDone] = useState<string | null>(null);
  const reset = () => { setGroup(c.group); setKo(c.knockout); setSf(c.semi); setFi(c.final); };
  const stages: [string, string][] = [
    ["Groups", scoringLabel(c.group)],
    ["Quarter-finals", c.knockout ? scoringLabel(c.knockout) : "Same as groups"],
    ["Semi-finals", c.semi ? scoringLabel(c.semi) : "Same as quarter-finals"],
    ["Final", c.final ? scoringLabel(c.final) : "Same as quarter-finals"],
  ];
  const summary = (
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {stages.map(([k, v]) => (
        <div key={k} className="rounded-xl bg-surface-2 px-3 py-2.5">
          <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3">{k}</dt>
          <dd className="mt-0.5 text-sm font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <Card className="space-y-4 p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[17px] font-bold">{c.name}</p>
          {done && !open && <p className="text-sm text-brand">{done}</p>}
        </div>
        {!open && (
          <Button variant="secondary" className="shrink-0" onClick={() => { reset(); setDone(null); setOpen(true); }}>Edit rules</Button>
        )}
      </div>
      {!open && summary}
      {open && (
        <div className="space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-ink-2">Group stage</p>
            <ScoringEditor value={group} onChange={setGroup} disabled={!!busy} compact />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Quarter-finals (and earlier knockout rounds)</p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={ko === null} disabled={!!busy}
                onChange={(e) => setKo(e.target.checked ? null : group)} /> Same as group stage
            </label>
            {ko !== null && <ScoringEditor value={ko} onChange={setKo} disabled={!!busy} compact />}
          </div>
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Semi-finals</p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={sf === null} disabled={!!busy}
                onChange={(e) => setSf(e.target.checked ? null : (ko ?? group))} /> Same as quarter-finals
            </label>
            {sf !== null && <ScoringEditor value={sf} onChange={setSf} disabled={!!busy} compact />}
          </div>
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Final</p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={fi === null} disabled={!!busy}
                onChange={(e) => setFi(e.target.checked ? null : (ko ?? group))} /> Same as quarter-finals
            </label>
            {fi !== null && <ScoringEditor value={fi} onChange={setFi} disabled={!!busy} compact />}
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!!busy} onClick={async () => {
              const r = await run("host_set_match_format", { p_category: c.id, p_group: group, p_knockout: ko ?? "", p_semi: sf ?? "", p_final: fi ?? "" });
              if (r.ok) {
                const d = (r.data ?? {}) as { upcoming?: number; kept?: number };
                setDone(`Saved. ${d.upcoming ?? 0} upcoming match${d.upcoming === 1 ? "" : "es"} use the new rules${d.kept ? `; ${d.kept} live or finished kept theirs` : ""}.`);
                setOpen(false);
              }
            }}>{busy ? "Saving…" : "Save format"}</Button>
            <Button variant="secondary" disabled={!!busy} onClick={() => { reset(); setOpen(false); }}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ── draw ─────────────────────────────────────────────────────────────────
export function GenerateDraw({ categoryId, teams, hasDraft, pickleballFormat }: { categoryId: string; teams: number; hasDraft: boolean; pickleballFormat?: string }) {
  const { run, busy, error } = useRpc();
  const extra = pickleballFormat === "knockout_plate" || pickleballFormat === "double_elim";
  const [f, setF] = useState({ format: extra ? pickleballFormat! : teams >= 6 ? "groups_knockout" : teams >= 4 ? "round_robin" : "knockout", group: 4, q: 2 });
  const make = (seeding: "random" | "custom") => {
    if (hasDraft && !window.confirm("Replace the current draft? Your changes to it are lost.")) return;
    void run(pickleballFormat ? "pb_generate_draw" : "generate_draw",
      { p_category: categoryId, p_format: f.format, p_group_size: f.group, p_qualifiers: f.q, p_seeding: seeding }, { tag: seeding });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <Field label="Format">
          <select className={small} value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}>
            <option value="groups_knockout">Groups, then knockout</option>
            <option value="round_robin">Round robin (everyone plays everyone)</option>
            <option value="knockout">Knockout only</option>
            {pickleballFormat && <option value="knockout_plate">Knockout with a plate (first-round losers play on)</option>}
            {pickleballFormat && <option value="double_elim">Double elimination (out after two losses)</option>}
          </select>
        </Field>
        {f.format === "groups_knockout" && (
          <>
            <Field label="Teams per group"><input type="number" min={3} max={8} className={cx(small, "w-20")} value={f.group} onChange={(e) => setF({ ...f, group: Number(e.target.value) })} /></Field>
            <Field label="Qualify per group"><input type="number" min={1} max={4} className={cx(small, "w-20")} value={f.q} onChange={(e) => setF({ ...f, q: Number(e.target.value) })} /></Field>
          </>
        )}
      </div>
      <p className="text-sm font-semibold">How should teams be grouped?</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={!!busy || teams < 2} onClick={() => make("random")}
          className="rounded-xl border border-line p-3 text-left hover:border-brand disabled:opacity-50">
          <span className="block font-semibold">{busy === "random" ? "Drawing…" : "🎲 Random grouping"}</span>
          <span className="block text-xs text-ink-2">The site shuffles all {teams} teams into groups for you.</span>
        </button>
        <button type="button" disabled={!!busy || teams < 2} onClick={() => make("custom")}
          className="rounded-xl border border-line p-3 text-left hover:border-brand disabled:opacity-50">
          <span className="block font-semibold">{busy === "custom" ? "Building…" : "✋ Custom grouping"}</span>
          <span className="block text-xs text-ink-2">You choose which teams go in which group.</span>
        </button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <p className="text-xs text-ink-3">Both make a draft only you can see. You can still move any team before you publish, and swap teams between groups after publishing until they start playing.</p>
    </div>
  );
}

/** Published group draw: swap two teams (between groups or inside one). Fixtures, times and courts stay. */
export function SwapPublishedTeams({ drawId, teams }: { drawId: string; teams: DrawTeam[] }) {
  const { run, busy, error } = useRpc();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const name = (id: string) => teams.find((t) => t.id === id);
  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
      <p className="font-semibold">Change groups</p>
      <p className="text-xs text-ink-2">Swap two teams. Each takes the other&apos;s place, so match times and courts stay the same. Works until either team starts a match.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Team">
          <select className={cx(small, "max-w-72")} value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">Choose…</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.group ? `${t.group}: ` : ""}{t.name}</option>)}
          </select>
        </Field>
        <Field label="Swap with">
          <select className={cx(small, "max-w-72")} value={b} onChange={(e) => setB(e.target.value)}>
            <option value="">Choose…</option>
            {teams.filter((t) => t.id !== a).map((t) => <option key={t.id} value={t.id}>{t.group ? `${t.group}: ` : ""}{t.name}</option>)}
          </select>
        </Field>
        <Button disabled={!!busy || !a || !b || a === b} onClick={async () => {
          const r = await run("swap_published_teams", { p_draw: drawId, p_entry_1: a, p_entry_2: b });
          if (r.ok) { setA(""); setB(""); }
        }}>{busy ? "Swapping…" : `Swap${a && b ? ` ${name(a)?.group ?? ""}↔${name(b)?.group ?? ""}` : ""}`}</Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}

type DrawTeam = { id: string; name: string; group: string | null };
type DrawSlot = { node: string; side: "a" | "b"; label: string; entry: string | null };

/** Arrange a draft: put any team in any place. Knockout places include byes;
 *  in groups, swap two teams or move one to another group. */
export function ArrangeDraw({ drawId, format, teams, slots, startOpen }: {
  drawId: string; format: string; teams: DrawTeam[]; slots: DrawSlot[]; startOpen: boolean;
}) {
  const { run, busy, error } = useRpc();
  const [open, setOpen] = useState(startOpen);
  const groups = [...new Set(teams.map((t) => t.group).filter(Boolean) as string[])].sort();
  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Edit draw</Button>;
  return (
    <div className="space-y-3 rounded-xl border border-line p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Edit draw</p>
        <button type="button" className="text-xs font-semibold text-ink-3" onClick={() => setOpen(false)}>Done</button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {format === "knockout" ? (
        <>
          <p className="text-xs text-ink-3">Pick the team for each place. The team already there swaps into the old place; choosing a team for a bye gives it the bye.</p>
          <ol className="grid gap-2 sm:grid-cols-2">
            {[...new Set(slots.map((s) => s.node))].map((node) => (
              <li key={node} className="space-y-1 rounded-lg bg-surface-2 p-2">
                <p className="text-[11px] font-semibold text-ink-3">{slots.find((s) => s.node === node)!.label}</p>
                {slots.filter((s) => s.node === node).map((s) => (
                  <select key={s.side} className={cx(small, "w-full")} value={s.entry ?? ""} disabled={!!busy} aria-label={`${s.label} ${s.side === "a" ? "first" : "second"} team`}
                    onChange={(e) => e.target.value && void run("place_draw_team", { p_draw: drawId, p_entry: e.target.value, p_node: s.node, p_side: s.side })}>
                    {!s.entry && <option value="">— Bye —</option>}
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                ))}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <p className="text-xs text-ink-3">{format === "round_robin"
            ? "Everyone plays everyone, so only the order changes. Swap two teams to change who plays first."
            : "Swap two teams, or move a team to another group."}</p>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {teams.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                {format === "groups_knockout" && (
                  <select className={small} value={t.group ?? ""} disabled={!!busy} aria-label={`Group for ${t.name}`}
                    onChange={(e) => void run("place_draw_team", { p_draw: drawId, p_entry: t.id, p_group: e.target.value })}>
                    {groups.map((g) => <option key={g} value={g}>Group {g}</option>)}
                  </select>
                )}
                <select className={small} value="" disabled={!!busy} aria-label={`Swap ${t.name} with`}
                  onChange={(e) => e.target.value && void run("swap_draw_teams", { p_draw: drawId, p_entry_1: t.id, p_entry_2: e.target.value })}>
                  <option value="">Swap with…</option>
                  {teams.filter((o) => o.id !== t.id).map((o) => <option key={o.id} value={o.id}>{o.group && format !== "round_robin" ? `${o.group}: ` : ""}{o.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function DiscardDraw({ drawId }: { drawId: string }) {
  const { run, busy, error } = useRpc();
  return (
    <span className="flex flex-col items-start gap-1">
      <Button variant="danger" disabled={!!busy} onClick={() => {
        if (window.confirm("Delete this draft draw? Nobody has seen it; you can make a new one any time.")) void run("discard_draw", { p_draw: drawId });
      }}>Cancel draft</Button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}

export function PublishDraw({ drawId, startsOn, courts }: { drawId: string; startsOn: string; courts: string[] }) {
  const { run, busy, error } = useRpc();
  const [start, setStart] = useState(`${startsOn}T09:00`);
  const [mins, setMins] = useState(45);
  const [pick, setPick] = useState<string[]>(courts);
  return (
    <div className="space-y-3 rounded-xl border border-brand/40 bg-brand-soft/30 p-3 text-sm">
      <p className="font-semibold">Publish</p>
      <p className="text-xs text-ink-2">Creates every match, schedules courts and times (no team plays twice at once), makes the draw public and emails all players. After publishing, teams can only change through walkovers or player replacements.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="First match"><input type="datetime-local" className={small} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Minutes per match"><input type="number" min={10} max={240} className={cx(small, "w-24")} value={mins} onChange={(e) => setMins(Number(e.target.value))} /></Field>
      </div>
      {courts.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {courts.map((c) => (
            <label key={c} className="flex items-center gap-1.5">
              <input type="checkbox" checked={pick.includes(c)} onChange={(e) => setPick(e.target.checked ? [...pick, c] : pick.filter((x) => x !== c))} /> {c}
            </label>
          ))}
        </div>
      ) : <p className="text-xs text-warn">No courts set up. Everything goes on &quot;Court 1&quot;. Add courts in Overview.</p>}
      {error && <Notice tone="danger">{error}</Notice>}
      <Button disabled={!!busy} onClick={() => {
        if (!window.confirm("Publish this draw? Players are emailed straight away.")) return;
        void run("publish_draw", { p_draw: drawId, p_start_at: new Date(start).toISOString(), p_match_minutes: mins, p_courts: pick.length ? pick : null });
      }}>{busy ? "Publishing…" : "Publish draw"}</Button>
    </div>
  );
}

export function UnpublishDraw({ drawId }: { drawId: string }) {
  const { run, busy, error } = useRpc();
  return (
    <span className="flex flex-col gap-1">
      <Button variant="secondary" disabled={!!busy} onClick={() => {
        const reason = ask("Cancel the published draw? It goes back to a draft you can edit or delete. Only possible before any match starts. Reason:");
        if (reason) void run("unpublish_draw", { p_draw: drawId, p_reason: reason });
      }}>Cancel published draw</Button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}

/** Move a match to another court (court scorers follow the court). */
export function CourtPicker({ matchId, court, videoUrl, courts }: { matchId: string; court: string; videoUrl: string | null; courts: string[] }) {
  const { run, busy, error } = useRpc();
  const options = [...new Set([...courts, ...(court ? [court] : [])])];
  if (!options.length) return null;
  return (
    <span className="inline-flex items-center gap-1">
      <select aria-label="Court" className={cx(small, "py-1 text-xs")} value={court} disabled={!!busy}
        onChange={(e) => {
          if (!e.target.value || e.target.value === court) return;
          // keep the video link: set_match_details replaces it with what we send
          void run("set_match_details", { p_match: matchId, p_video_url: videoUrl ?? "", p_court: e.target.value });
        }}>
        {!court && <option value="">No court</option>}
        {options.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}

/** Published draw: rename knockout rounds, and choose which group places meet
 *  (A1, C2…) in first-round slots that don't have teams yet. */
export function KnockoutEditor({ format, nodes, names }: {
  format: string;
  nodes: { id: string; round: number; idx: number; label: string; source_a: string | null; source_b: string | null; entry_a: string | null; entry_b: string | null; match_id: string | null }[];
  names: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const label = (id: string) => names[id] ?? "?";
  if (!nodes.length) return null;
  const sorted = [...nodes].sort((a, b) => a.round - b.round || a.idx - b.idx);
  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
      <button type="button" className="font-semibold text-brand" onClick={() => setOpen(!open)}>
        {open ? "▾" : "▸"} Edit knockout names and pairings
      </button>
      {open && (
        <>
          <p className="text-xs text-ink-2">Rename any round. For the first round you can also choose who meets whom (A1 = winner of group A, C2 = runner-up of C) until the teams are known. Using a place that&apos;s already in another slot swaps the two.</p>
          <ul className="divide-y divide-line">
            {sorted.map((n) => <KnockoutRow key={n.id} n={n} label={label} pairable={format === "groups_knockout" && n.round === 1 && !n.entry_a && !n.entry_b && !n.match_id} />)}
          </ul>
        </>
      )}
    </div>
  );
}

function KnockoutRow({ n, label, pairable }: {
  n: { id: string; label: string; source_a: string | null; source_b: string | null; entry_a: string | null; entry_b: string | null };
  label: (entryId: string) => string; pairable: boolean;
}) {
  const { run, busy, error } = useRpc();
  const [name, setName] = useState(n.label);
  const [sa, setSa] = useState(n.source_a ?? "");
  const [sb, setSb] = useState(n.source_b ?? "");
  useEffect(() => { setName(n.label); setSa(n.source_a ?? ""); setSb(n.source_b ?? ""); }, [n.label, n.source_a, n.source_b]);
  const dirty = name.trim() !== n.label || (pairable && (sa.toUpperCase() !== (n.source_a ?? "") || sb.toUpperCase() !== (n.source_b ?? "")));
  const who = (e: string | null, src: string | null) => (e ? label(e) : src ?? "?");
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <input aria-label="Round name" maxLength={40} className={cx(small, "w-44")} value={name} onChange={(e) => setName(e.target.value)} />
      {pairable ? (
        <span className="inline-flex items-center gap-1">
          <input aria-label="Side A place" className={cx(small, "w-14 uppercase")} maxLength={3} value={sa} onChange={(e) => setSa(e.target.value)} />
          <span className="text-ink-3">vs</span>
          <input aria-label="Side B place" className={cx(small, "w-14 uppercase")} maxLength={3} value={sb} onChange={(e) => setSb(e.target.value)} />
        </span>
      ) : (
        <span className="text-xs text-ink-2">{who(n.entry_a, n.source_a)} <span className="text-ink-3">vs</span> {who(n.entry_b, n.source_b)}</span>
      )}
      <Button variant="secondary" disabled={!!busy || !dirty} onClick={() => void run("host_edit_knockout", {
        p_node: n.id,
        p_label: name.trim() !== n.label ? name.trim() : null,
        p_source_a: pairable && sa.toUpperCase() !== (n.source_a ?? "") ? sa.toUpperCase() : null,
        p_source_b: pairable && sb.toUpperCase() !== (n.source_b ?? "") ? sb.toUpperCase() : null,
      })}>{busy ? "Saving…" : "Save"}</Button>
      {error && <span className="w-full text-xs text-danger">{error}</span>}
    </li>
  );
}

// India time parts of a timestamp: "2026-10-10" and "08:25"
function istParts(iso: string) {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
  return { date, time };
}

/** Change one match's start time (India time; the date stays the same). */
export function TimePicker({ matchId, scheduledAt, videoUrl, defaultDate }: { matchId: string; scheduledAt: string | null; videoUrl: string | null; defaultDate: string }) {
  const { run, busy, error } = useRpc();
  const cur = scheduledAt ? istParts(scheduledAt) : { date: defaultDate, time: "" };
  const [val, setVal] = useState(cur.time);
  useEffect(() => setVal(cur.time), [cur.time]);
  const save = () => {
    if (!val || val === cur.time) return;
    void run("set_match_details", {
      p_match: matchId, p_video_url: videoUrl ?? "",
      p_scheduled_at: new Date(`${cur.date}T${val}:00+05:30`).toISOString(),
    });
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input type="time" aria-label="Start time" className={cx(small, "py-1 text-xs")} value={val} disabled={!!busy}
        onChange={(e) => setVal(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}

/** Running late: move every match that hasn't started (on one court or all) by N minutes. */
export function ShiftSchedule({ tournamentId, courts }: { tournamentId: string; courts: string[] }) {
  const { run, busy, error } = useRpc();
  const [mins, setMins] = useState(15);
  const [court, setCourt] = useState("");
  const [done, setDone] = useState<string | null>(null);
  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
      <p className="font-semibold">Running late or early?</p>
      <p className="text-xs text-ink-2">Moves every match that hasn&apos;t started yet. Live and finished matches stay as they are. Use a minus number to bring matches earlier.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Minutes"><input type="number" min={-240} max={480} step={5} className={cx(small, "w-24")} value={mins} onChange={(e) => setMins(Number(e.target.value))} /></Field>
        <Field label="Which court">
          <select className={small} value={court} onChange={(e) => setCourt(e.target.value)}>
            <option value="">All courts</option>
            {courts.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Button disabled={!!busy || !mins} onClick={async () => {
          const where = court || "all courts";
          if (!window.confirm(`Move every match not yet started on ${where} ${mins > 0 ? "later" : "earlier"} by ${Math.abs(mins)} minutes?`)) return;
          setDone(null);
          const r = await run("shift_schedule", { p_tournament: tournamentId, p_minutes: mins, p_court: court || null });
          if (r.ok) setDone(`${r.data ?? 0} matches moved.`);
        }}>{busy ? "Moving…" : "Move matches"}</Button>
      </div>
      {done && <p className="text-xs text-brand">{done}</p>}
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}

// ── match day: every court on one screen ─────────────────────────────────
export function MatchDay({ tournamentId, initial, courts }: { tournamentId: string; initial: MatchRow[]; courts: string[] }) {
  const { rows } = useLiveMatches(initial, { kind: "tournament", id: tournamentId });
  const NO_COURT = "No court set";
  const names = [...new Set([...courts, ...rows.map((m) => m.court).filter(Boolean)])];
  // matches added by hand without a court still need a card, or nobody can find them here
  if (rows.some((m) => !m.court && (m.status === "live" || m.status === "scheduled"))) names.push(NO_COURT);
  const { run, busy, error, setError } = useRpc();
  // one id per phone, shared with the full scoring screen (lets the server tell this phone's taps from others')
  const deviceRef = useRef("");
  useEffect(() => {
    try {
      let d = localStorage.getItem("pulse.device");
      if (!d) { d = crypto.randomUUID(); localStorage.setItem("pulse.device", d); }
      deviceRef.current = d;
    } catch { deviceRef.current = crypto.randomUUID(); }
  }, []);
  const tap = async (m: MatchRow, op: Record<string, unknown>) => {
    const r = await run("apply_score", { p_match: m.id, p_client_id: crypto.randomUUID(), p_op: { ...op, device_id: deviceRef.current || undefined, expected_version: m.version } }, { refresh: false });
    return r;
  };
  // Undo of a change made on another phone asks first (same as the full scoring screen).
  const undo = async (m: MatchRow) => {
    const { error } = await createClient().rpc("apply_score", {
      p_match: m.id, p_client_id: crypto.randomUUID(), p_op: { type: "undo", device_id: deviceRef.current || undefined, expected_version: m.version },
    });
    if (error?.code === "PT412") {
      if (!window.confirm(error.message)) return;
      setError(null);
      await tap(m, { type: "undo", confirm_other: true });
      return;
    }
    setError(error ? error.message : null);
  };
  const short = (n: string) => n.split(" ")[0];

  return (
    <div className="space-y-3">
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {names.map((c) => {
          const here = rows.filter((m) => (c === NO_COURT ? !m.court : m.court === c));
          const lives = here.filter((m) => m.status === "live");
          const live = lives[0];
          const next = here.filter((m) => m.status === "scheduled").sort((a, b) => (a.scheduled_at ?? "~").localeCompare(b.scheduled_at ?? "~"))[0];
          const m = live ?? next;
          const cur = m?.sets.length ? m.sets[m.sets.length - 1]! : [0, 0];
          return (
            <Card key={c} className={cx("space-y-3 p-4", lives.length > 1 ? "border-live" : live && "border-live/40")}>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">{c}</h3>
                {lives.length > 1 ? <Pill tone="live">Clash · {lives.length} live</Pill> : live ? <LiveBadge /> : next ? <Pill>Next {next.scheduled_at ? fmtTime(next.scheduled_at) : ""}</Pill> : <Pill tone="brand">Free</Pill>}
              </div>
              {lives.length > 1 && (
                <p className="rounded-lg bg-live-soft px-3 py-2 text-[13px] text-live">
                  {lives.map((x) => x.round_label).join(" and ")} are both live here. Open one with Full scoring and use Change court.
                </p>
              )}
              {m ? (
                <>
                  <p className="text-xs text-ink-2">{m.tournament_categories ? `${categoryLabel(m.tournament_categories.division, m.tournament_categories.level)} · ` : ""}{m.round_label}{m.sets.length > 1 ? ` · sets ${m.sets.slice(0, -1).map((s) => s.join("-")).join(", ")}` : ""}</p>
                  {(["a", "b"] as const).map((side) => (
                    <div key={side} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                        {sideName(m, side, short)}
                      </span>
                      <span className="score w-9 text-right text-3xl font-bold">{cur[side === "a" ? 0 : 1]}</span>
                      <button type="button" disabled={!!busy || m.status === "final"} onClick={() => void tap(m, { type: "game", side })}
                        className="min-h-11 min-w-14 rounded-xl bg-brand font-black text-brand-ink disabled:opacity-40">+1</button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2 text-xs">
                    {m.status === "scheduled" && <button type="button" className="min-h-9 rounded-lg border border-line px-3 font-semibold text-ink" onClick={() => void tap(m, { type: "start" })}>Start</button>}
                    {live && <button type="button" className="font-semibold text-ink-2" onClick={() => void undo(m)}>Undo</button>}
                    <Link href={`/host/m/${m.id}`} className="ml-auto font-semibold text-brand">Full scoring →</Link>
                  </div>
                </>
              ) : <p className="text-sm text-ink-3">Nothing scheduled.</p>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export function MatchResultMenu({ m }: { m: Pick<MatchRow, "id" | "status" | "result"> & { teamA: string; teamB: string } }) {
  const { run, busy, error } = useRpc();
  if (m.status === "voided") return null;
  const record = (result: "walkover" | "retired" | "cancelled") => {
    let winner: "a" | "b" | null = null;
    if (result !== "cancelled") {
      const w = window.prompt(`${result === "walkover" ? "Walkover" : "Retirement"}: which team WINS? Type A (${m.teamA}) or B (${m.teamB})`);
      if (!w || !["a", "b"].includes(w.trim().toLowerCase())) return;
      winner = w.trim().toLowerCase() as "a" | "b";
    }
    const reason = ask("Reason (kept in the log):");
    if (reason) void run("set_match_result", { p_match: m.id, p_result: result, p_winner: winner, p_reason: reason });
  };
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      {m.result !== "played" && <Pill tone="warn">{RESULT_LABEL[m.result]}</Pill>}
      <select className="rounded border border-line bg-surface px-1 py-0.5" value="" disabled={!!busy} aria-label="Record result"
        onChange={(e) => e.target.value && record(e.target.value as "walkover" | "retired" | "cancelled")}>
        <option value="">Result…</option>
        <option value="walkover">Walkover</option>
        <option value="retired">Retirement</option>
        <option value="cancelled">Not played</option>
      </select>
      {error && <span className="text-danger">{error}</span>}
    </span>
  );
}
