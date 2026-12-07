"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Avatar, Button, Card, cx, inputCls, LevelBadge, Notice, Pill } from "@/components/ui";
import { RATINGS_PUBLIC } from "@/lib/flags";
import { categoryLabel, DIVISION_LABEL, type Division, DIVISIONS, fmtRating, type Level } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

export interface EligibleCategory {
  category_id: string;
  division: Division;
  level: Level;
  max_teams: number;
  teams: number;
  allowed: boolean;
  reason: string | null;
}

interface Partner {
  player_id: string;
  full_name: string;
  city: string;
  level: Level | null;
  rating: number | null;
  status: "available" | "registered" | "ineligible";
  reason: string | null;
}

type Mode = "choose" | "random";

const STEPS = ["Category", "Teammate", "Confirm"];

export function RegisterWizard({ tournamentId, categories: allCats, myGender, pickleball = false, formats = {} }: {
  tournamentId: string; categories: EligibleCategory[]; myGender: "M" | "F"; pickleball?: boolean; formats?: Record<string, string>;
}) {
  // pickleball leagues are squads the organiser picks: no self sign-up
  const categories = pickleball ? allCats.filter((c) => formats[c.category_id] !== "league") : allCats;
  /** one player per entry: singles, Americano / Mexicano, ladder */
  const solo = (c: EligibleCategory | null) => !!c && pickleball && (c.division === "MS" || c.division === "WS" || ["americano", "mexicano", "ladder"].includes(formats[c.category_id] ?? ""));
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [step, setStep] = useState(0);
  const [cat, setCat] = useState<EligibleCategory | null>(null);
  const [mode, setMode] = useState<Mode>("choose");
  const [partner, setPartner] = useState<Partner | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Partner[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // type-ahead search, debounced (searching flag is set by the input handler)
  useEffect(() => {
    if (!cat || mode !== "choose" || query.trim().length < 1) return;
    const h = setTimeout(async () => {
      const { data, error } = await supabase.rpc("search_partners", { p_category: cat.category_id, p_query: query.trim() });
      setSearching(false);
      if (error) { setError(error.message); return; }
      setResults((data ?? []) as Partner[]);
    }, 250);
    return () => clearTimeout(h);
  }, [query, cat, mode, supabase]);

  // a man never needs to see Women's categories (and vice versa) — Mixed is for both
  const mine = [...DIVISIONS, ...(pickleball ? (["MS", "WS"] as Division[]) : [])]
    .filter((d) => d === "XD" || d === "OD" || d === (myGender === "M" ? "MD" : "WD") || d === (myGender === "M" ? "MS" : "WS"));
  const byDivision = mine
    .map((d) => [d, categories.filter((c) => c.division === d)] as const)
    .filter(([, cs]) => cs.length > 0);

  async function submit() {
    if (!cat) return;
    setBusy(true);
    setError(null);
    const single = solo(cat);
    const res = single
      ? await supabase.rpc("register_single", { p_category: cat.category_id })
      : mode === "random"
      ? await supabase.rpc("register_solo", { p_category: cat.category_id })
      : await supabase.rpc("register_team", { p_category: cat.category_id, p_partner: partner!.player_id });
    setBusy(false);
    if (res.error) { setError(res.error.message); return; }
    setDone(single
      ? `You're entered in ${categoryLabel(cat.division, cat.level)}. If it was full you're on the waiting list; check My registrations.`
      : mode === "random"
      ? `You're in the random-teammate pool for ${categoryLabel(cat.division, cat.level)}. The host will pair you before the event, and you'll get a notification on PULSE.`
      : `Request sent to ${partner!.full_name}. Your team is registered as soon as they accept. You'll both see it in your PULSE notifications.`);
    router.refresh();
  }

  if (done) {
    return (
      <Card className="space-y-4 p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-2xl text-brand" aria-hidden>✓</div>
        <p className="text-lg font-bold">{solo(cat) ? "You're registered" : mode === "random" ? "You're in the pool" : "Request sent"}</p>
        <p className="text-sm text-ink-2">{done}</p>
        <div className="flex justify-center gap-2">
          <Link href="/me#registrations" className="font-semibold text-brand">My registrations</Link>
          <span className="text-ink-3">·</span>
          <Link href={`/tournaments/${tournamentId}`} className="font-semibold text-brand">Back to tournament</Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }} aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="space-y-2" aria-current={i === step ? "step" : undefined}>
            <span className={cx("block h-1 rounded-full", i < step ? "bg-brand" : i === step ? "bg-ink" : "bg-line")} />
            <span className={cx("block text-[13px] font-semibold", i <= step ? "text-ink" : "text-ink-3")}>
              <span className="score mr-1 text-sm">{i + 1}</span>{s}
            </span>
          </li>
        ))}
      </ol>

      {error && <Notice tone="danger">{error}</Notice>}

      {step === 0 && (
        <div className="space-y-5">
          <p className="text-sm text-ink-2">{pickleball ? "Brackets are self-declared: pick the level you really play at." : "Categories follow your rating. You can always play up, never down."}</p>
          {byDivision.map(([d, cs]) => (
            <div key={d} className="space-y-2">
              <h2 className="text-sm font-bold uppercase tracking-wide text-ink-3">{DIVISION_LABEL[d]}</h2>
              {cs.map((c) => {
                const full = c.teams >= c.max_teams;
                return (
                  <button key={c.category_id} type="button" disabled={!c.allowed}
                    onClick={() => { setCat(c); setPartner(null); setQuery(""); setError(null); setStep(solo(c) ? 2 : 1); }}
                    className={cx("flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition",
                      c.allowed ? "border-line bg-surface hover:border-brand" : "cursor-not-allowed border-line bg-surface-2 opacity-70")}>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-bold">
                        {DIVISION_LABEL[c.division]} <LevelBadge level={c.level} />
                        {pickleball && formats[c.category_id] && ["americano", "mexicano", "ladder"].includes(formats[c.category_id]!) && <Pill>{formats[c.category_id]![0]!.toUpperCase() + formats[c.category_id]!.slice(1)}: sign up alone</Pill>}
                      </span>
                      <span className="mt-1 block text-sm text-ink-2">
                        {c.allowed ? `${c.max_teams - c.teams} of ${c.max_teams} spots left` : c.reason}
                      </span>
                    </span>
                    {c.allowed ? <span className="text-brand" aria-hidden>→</span> : full ? <Pill>Full</Pill> : <Pill>Not available</Pill>}
                  </button>
                );
              })}
            </div>
          ))}
          {!categories.length && <Notice>This tournament has no categories yet.</Notice>}
        </div>
      )}

      {step === 1 && cat && (
        <div className="space-y-4">
          <p className="font-semibold">{categoryLabel(cat.division, cat.level)}</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How do you want a teammate?">
            {([["choose", "Choose teammate", "Pick someone you know"], ["random", "Random teammate", "Host pairs you up"]] as const).map(([k, t, s]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k}
                onClick={() => { setMode(k); setPartner(null); setError(null); }}
                className={cx("rounded-2xl border p-4 text-left", mode === k ? "border-brand bg-brand-soft" : "border-line bg-surface")}>
                <span className="block font-bold">{t}</span>
                <span className="block text-xs text-ink-2">{s}</span>
              </button>
            ))}
          </div>

          {mode === "choose" && (
            <div className="space-y-3">
              {!partner && <input className={inputCls} autoFocus placeholder={`Search ${cat.division === "XD" ? (myGender === "M" ? "women" : "men") : cat.division === "WD" ? "women" : cat.division === "OD" ? "players" : "men"} by name`}
                value={query} aria-label="Search players"
                onChange={(e) => { setQuery(e.target.value); setPartner(null); setSearching(e.target.value.trim().length > 0); if (!e.target.value.trim()) setResults([]); }} />}
              {searching && !partner && <p className="text-sm text-ink-3">Searching…</p>}
              {!searching && query.trim() && results.length === 0 && (
                <p className="text-sm text-ink-2">No signed-up players match “{query.trim()}”. Your partner needs a PULSE account first.</p>
              )}
              <ul className="space-y-2">
                {(partner ? results.filter((p) => p.player_id === partner.player_id) : results).map((p) => {
                  const ok = p.status === "available";
                  const picked = partner?.player_id === p.player_id;
                  return (
                    <li key={p.player_id}>
                      <button type="button" disabled={!ok} onClick={() => setPartner(p)}
                        className={cx("flex w-full items-center gap-3 rounded-2xl border p-3 text-left",
                          picked ? "border-brand bg-brand-soft" : "border-line bg-surface",
                          !ok && "cursor-not-allowed opacity-60")}>
                        <Avatar name={p.full_name} size={38} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 font-semibold">
                            {p.full_name} <LevelBadge level={p.level} />
                            {p.status === "registered" && <Pill tone="neutral">Registered</Pill>}
                          </span>
                          <span className="block text-xs text-ink-2">
                            {ok ? (pickleball || !RATINGS_PUBLIC ? p.city : `${p.city} · rating ${fmtRating(p.rating)}`) : p.reason}
                          </span>
                        </span>
                        {picked && <span className="text-brand" aria-hidden>✓</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {partner && (
                <button type="button" className="text-sm font-semibold text-brand" onClick={() => setPartner(null)}>
                  Change partner
                </button>
              )}
            </div>
          )}

          {mode === "random" && (
            <Notice tone="brand">
              You join this category&apos;s random-teammate pool. When registration closes, the host pairs players{pickleball ? "" : " of similar rating"}, and you get a notification with your partner&apos;s name.
            </Notice>
          )}

          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setStep(0)}>Back</Button>
            <Button className="flex-1" disabled={mode === "choose" && !partner} onClick={() => { setError(null); setStep(2); }}>
              Continue
            </Button>
          </div>
        </div>
      )}

      {step === 2 && cat && (
        <div className="space-y-4">
          <Card className="divide-y divide-line">
            <div className="flex justify-between p-4"><span className="text-ink-2">Category</span><span className="font-semibold">{categoryLabel(cat.division, cat.level)}</span></div>
            {!solo(cat) && (
              <div className="flex justify-between p-4">
                <span className="text-ink-2">Teammate</span>
                <span className="font-semibold">{mode === "random" ? "Random (host pairs you)" : partner?.full_name}</span>
              </div>
            )}
          </Card>
          {solo(cat) && formats[cat.category_id] === "americano" && <p className="text-sm text-ink-2">Americano: you play with a different partner every round, and your points add up on one table.</p>}
          {solo(cat) && formats[cat.category_id] === "mexicano" && <p className="text-sm text-ink-2">Mexicano: partners are picked from the standings each round so games stay close.</p>}
          {solo(cat) && formats[cat.category_id] === "ladder" && <p className="text-sm text-ink-2">Ladder: you join at the bottom and challenge players above you over the coming weeks.</p>}
          {!solo(cat) && mode === "choose" && (
            <p className="text-sm text-ink-2">{partner?.full_name} gets a notification on PULSE to accept. They have 48 hours, so let them know to check. Your place is confirmed when they accept.</p>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setStep(solo(cat) ? 0 : 1)} disabled={busy}>Back</Button>
            <Button className="flex-1" onClick={submit} disabled={busy}>
              {busy ? "Sending…" : solo(cat) ? "Register" : mode === "random" ? "Join random pool" : "Send request"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
