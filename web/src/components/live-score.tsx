import Link from "next/link";
import { cx } from "@/components/ui";
import type { MatchRow } from "@/lib/queries";

export function shortName(name: string) {
  const [first, ...rest] = name.split(" ");
  return rest.length ? `${first} ${rest[rest.length - 1]![0]}.` : first!;
}

/** The live scoreboard rows: serve dot, team, set score, current game box.
 *  Used on Home ("Live now") and on the Live courts tab, so both look the same. */
export function LiveScoreRows({ m }: { m: MatchRow }) {
  const sets = m.sets.length ? m.sets : [[0, 0] as [number, number]];
  const pts = m.live_state?.points ? String(m.live_state.points).split("-") : null;   // "15-30" → a 15, b 30
  const row = (side: 0 | 1, p1: string, p2: string) => (
    <div className="flex items-center gap-3">
      <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", m.live_state?.serving === (side ? "b" : "a") ? "bg-ball ring-1 ring-brand" : "bg-transparent")} />
      <Link href={`/matches/${m.id}`} className="relative z-10 min-w-0 flex-1 truncate font-semibold hover:underline">{p1} & {p2}</Link>
      <div className="flex gap-2 tabular">
        {sets.map((s, i) => (
          <span key={i} className={cx("w-6 text-center", i === sets.length - 1 ? "text-2xl font-black" : "text-base text-ink-2")}>{s[side]}</span>
        ))}
      </div>
      {pts && (
        <span className="w-12 shrink-0 rounded-lg border border-live py-1 text-center text-2xl font-black text-live tabular">{pts[side] ?? "0"}</span>
      )}
    </div>
  );
  return (
    <div className="space-y-2">
      {pts && <p className="text-right text-[10px] font-semibold uppercase tracking-wide text-live">Set score · Current game</p>}
      {row(0, shortName(m.a1p.full_name), shortName(m.a2p.full_name))}
      {row(1, shortName(m.b1p.full_name), shortName(m.b2p.full_name))}
    </div>
  );
}
