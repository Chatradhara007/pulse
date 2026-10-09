import Link from "next/link";
import { cx, LiveBadge, Pill } from "@/components/ui";
import { categoryLabel, fmtTime, youtubeId } from "@/lib/format";
import { type MatchRow, RESULT_LABEL, sortSets, winner } from "@/lib/queries";

function Team({ p1, p2, won, serving }: { p1: { id: string; full_name: string }; p2: { id: string; full_name: string }; won: boolean; serving: boolean }) {
  return (
    <div className={cx("min-w-0 truncate text-[15px]", won ? "font-bold" : "font-medium")}>
      <Link href={`/players/${p1.id}`} className="relative z-10 hover:underline">{p1.full_name}</Link>
      <span className="text-ink-3"> & </span>
      <Link href={`/players/${p2.id}`} className="relative z-10 hover:underline">{p2.full_name}</Link>
      {serving && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-ball align-middle ring-1 ring-brand" title="serving" />}
    </div>
  );
}

export function MatchCard({ m, showTournament = false, highlight }: { m: MatchRow; showTournament?: boolean; highlight?: string }) {
  const sets = sortSets(m);
  const w = winner(m);
  const live = m.status === "live";
  const cat = m.tournament_categories;
  const hasVideo = !!youtubeId(m.video_url);
  // on a player's profile, say how the match went for THEM
  const onA = highlight ? [m.a1p.id, m.a2p.id].includes(highlight) : false;
  const result = highlight && w ? ((w === "a") === onA ? "won" : "lost") : null;
  const meta = [
    showTournament && m.tournaments?.name,
    cat && categoryLabel(cat.division, cat.level),
    m.round_label,
    m.court,
  ].filter(Boolean).join(" · ");

  return (
    <div className={cx("relative rounded-2xl border bg-surface p-4 transition hover:border-brand/50", live ? "border-live/40" : "border-line",
      highlight && "ring-1 ring-brand/20")}>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-ink-3">
        {/* the whole card opens the match; player names above it link to profiles */}
        <Link href={`/matches/${m.id}`} className="min-w-0 truncate after:absolute after:inset-0 after:rounded-2xl after:content-['']">
          {meta || "Match"}
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {result && <Pill tone={result === "won" ? "brand" : "neutral"}>{result === "won" ? "Won" : "Lost"}</Pill>}
          {hasVideo && <Pill tone="neutral">▶ Video</Pill>}
          {live && <LiveBadge />}
          {m.status === "scheduled" && <span>{m.scheduled_at ? fmtTime(m.scheduled_at) : "Scheduled"}</span>}
          {m.status === "voided" && <Pill tone="danger">Voided</Pill>}
          {RESULT_LABEL[m.result] && <Pill tone="warn">{RESULT_LABEL[m.result]}</Pill>}
        </div>
      </div>
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5">
        <Team p1={m.a1p} p2={m.a2p} won={w === "a"} serving={live && m.live_state?.serving === "a"} />
        <Scores sets={sets.map((s) => [s.games_a, s.games_b])} side={0} won={w === "a"} />
        <Team p1={m.b1p} p2={m.b2p} won={w === "b"} serving={live && m.live_state?.serving === "b"} />
        <Scores sets={sets.map((s) => [s.games_a, s.games_b])} side={1} won={w === "b"} />
      </div>
      {live && m.live_state?.points && (
        <p className="mt-2 text-xs font-semibold text-live tabular">Current game {m.live_state.points}</p>
      )}
      {m.result !== "played" && m.result_note && <p className="mt-2 text-xs text-ink-3">{m.result_note}</p>}
    </div>
  );
}

function Scores({ sets, side, won }: { sets: number[][]; side: 0 | 1; won: boolean }) {
  if (!sets.length) return <span className="text-sm text-ink-3">–</span>;
  return (
    <div className="flex gap-2 tabular">
      {sets.map((s, i) => {
        const mine = s[side]!, theirs = s[1 - side]!;
        return (
          <span key={i} className={cx("w-5 text-center text-[15px]",
            mine > theirs ? "font-bold text-ink" : "text-ink-2", won && i === sets.length - 1 && "text-brand")}>
            {mine}
          </span>
        );
      })}
    </div>
  );
}
