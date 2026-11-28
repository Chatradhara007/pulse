"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, cx, LiveBadge } from "@/components/ui";
import { fmtTime } from "@/lib/format";

export type ScorerMatch = {
  id: string; court: string; scheduledAt: string | null; status: string;
  a: string; b: string; label: string; score?: string;
  group?: "beginner" | "medium" | "pro" | "mixed" | null;   // tab this match belongs to (all Mixed categories = "mixed")
};

const LEVEL_TABS = [
  { key: "beginner", label: "Beginner" },
  { key: "medium", label: "Intermediate" },
  { key: "mixed", label: "Mixed" },
  { key: "pro", label: "Advanced" },
] as const;

/** The volunteer's match list with a search box: type a player's name, a court
 *  ("Court 2"), or a group / round ("Group B", "Semi") to find the match fast. */
export function ScorerMatchList({ matches }: { matches: ScorerMatch[] }) {
  const [q, setQ] = useState("");
  const [level, setLevel] = useState<string>("all");
  const tabs = LEVEL_TABS.filter((t) => matches.some((m) => m.group === t.key));
  const active = tabs.some((t) => t.key === level) ? level : "all";
  const inLevel = active === "all" ? matches : matches.filter((m) => m.group === active);
  const toScore = (key: string) => matches.filter((m) => (key === "all" || m.group === key) && m.status !== "final").length;
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = terms.length
    ? inLevel.filter((m) => {
        const hay = `${m.a} ${m.b} ${m.court} ${m.label}`.toLowerCase().replace(/&/g, " ");
        return terms.every((t) => hay.includes(t));        // every word must match somewhere
      })
    : inLevel.filter((m) => m.status !== "final");     // finished matches only show up when searching

  // the one to score now: a live match, else the earliest one still to play
  const upcoming = matches.filter((m) => m.status === "scheduled" || m.status === "live")
    .sort((a, b) => (a.status === "live" ? -1 : b.status === "live" ? 1 : (a.scheduledAt ?? "~").localeCompare(b.scheduledAt ?? "~")));
  const nextUp = upcoming[0];

  return (
    <div className="space-y-3">
      {nextUp && !terms.length && (
        <Link href={`/host/m/${nextUp.id}`} className="block space-y-3 rounded-2xl border border-brand/40 bg-surface p-4">
          <span className="flex justify-between text-xs font-bold uppercase tracking-[0.08em]">
            <span className="text-brand">{nextUp.status === "live" ? "Live now" : "Next up"}{nextUp.court ? ` · ${nextUp.court}` : ""}</span>
            <span className="text-ink-2">{nextUp.scheduledAt ? fmtTime(nextUp.scheduledAt) : ""}</span>
          </span>
          <span className="block space-y-0.5">
            <span className="block text-lg font-bold">{nextUp.a}</span>
            <span className="block text-sm text-ink-3">v</span>
            <span className="block text-lg font-bold">{nextUp.b}</span>
          </span>
          {nextUp.label && <span className="block text-[13px] text-ink-2">{nextUp.label}</span>}
          <span className="flex min-h-12 items-center justify-center rounded-xl bg-brand text-base font-bold text-brand-ink">
            {nextUp.status === "live" ? "Continue scoring" : "Start scoring"}
          </span>
        </Link>
      )}
      {tabs.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Level">
          {[{ key: "all", label: "All" }, ...tabs].map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={t.key === active} onClick={() => setLevel(t.key)}
              className={cx("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold", t.key === active ? "border-ink bg-ink text-bg" : "border-line text-ink")}>
              {t.label} <span className="score text-[15px] opacity-70">{toScore(t.key)}</span>
            </button>
          ))}
        </div>
      )}
      {matches.length > 4 && (
        <div className="relative">
          <input
            type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search a player, court or group…"
            aria-label="Search matches"
            className="min-h-12 w-full rounded-xl border border-line bg-surface-2 px-4 py-2.5 pr-10 text-[15px] outline-none focus:border-brand"
          />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-2 py-1 text-ink-3 hover:text-ink">✕</button>
          )}
        </div>
      )}
      <Card className="divide-y divide-line">
        {shown.map((m) => (
          <Link key={m.id} href={m.status === "final" ? `/matches/${m.id}` : `/host/m/${m.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-surface-2">
            <span className="w-20 shrink-0 text-ink-3">{m.court || "—"}{m.scheduledAt ? ` · ${fmtTime(m.scheduledAt)}` : ""}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{m.a}</span>
              <span className="block truncate font-semibold text-ink-2">v {m.b}</span>
              {m.label && <span className="block truncate text-xs text-ink-3">{m.label}</span>}
            </span>
            {m.status === "live" ? <LiveBadge /> : m.status === "final" ? <span className="score text-base text-ink-2">{m.score || "Done"}</span> : <span className="font-semibold text-brand">Score →</span>}
          </Link>
        ))}
        {!shown.length && (
          <p className={cx("px-4 py-4 text-sm text-ink-2")}>
            {terms.length ? `No match found for “${q}”.` : "No matches left to score."}
          </p>
        )}
      </Card>
      {terms.length > 0 && shown.length > 0 && (
        <p className="text-xs text-ink-3">{shown.length} match{shown.length === 1 ? "" : "es"} found</p>
      )}
    </div>
  );
}
