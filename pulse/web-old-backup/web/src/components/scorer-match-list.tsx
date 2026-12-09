"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, cx, LiveBadge } from "@/components/ui";
import { fmtTime } from "@/lib/format";

export type ScorerMatch = {
  id: string; court: string; scheduledAt: string | null; status: string;
  a: string; b: string; label: string; score?: string;
  level?: "beginner" | "medium" | "pro" | null;
};

const LEVEL_TABS = [
  { key: "beginner", label: "Beginner" },
  { key: "medium", label: "Intermediate" },
  { key: "pro", label: "Advanced" },
] as const;

/** The volunteer's match list with a search box: type a player's name, a court
 *  ("Court 2"), or a group / round ("Group B", "Semi") to find the match fast. */
export function ScorerMatchList({ matches }: { matches: ScorerMatch[] }) {
  const [q, setQ] = useState("");
  const [level, setLevel] = useState<string>("all");
  const tabs = LEVEL_TABS.filter((t) => matches.some((m) => m.level === t.key));
  const active = tabs.some((t) => t.key === level) ? level : "all";
  const inLevel = active === "all" ? matches : matches.filter((m) => m.level === active);
  const toScore = (key: string) => matches.filter((m) => (key === "all" || m.level === key) && m.status !== "final").length;
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = terms.length
    ? inLevel.filter((m) => {
        const hay = `${m.a} ${m.b} ${m.court} ${m.label}`.toLowerCase().replace(/&/g, " ");
        return terms.every((t) => hay.includes(t));        // every word must match somewhere
      })
    : inLevel.filter((m) => m.status !== "final");     // finished matches only show up when searching

  return (
    <div className="space-y-2">
      {tabs.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Level">
          {[{ key: "all", label: "All" }, ...tabs].map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={t.key === active} onClick={() => setLevel(t.key)}
              className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold", t.key === active ? "bg-ink text-bg" : "bg-surface-2 text-ink-2")}>
              {t.label} <span className="font-normal opacity-70">{toScore(t.key)}</span>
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
            className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 pr-10 text-sm outline-none focus:border-brand"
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
            {m.status === "live" ? <LiveBadge /> : m.status === "final" ? <span className="tabular text-ink-2">{m.score || "Done"}</span> : <span className="text-brand">Score →</span>}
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
