"use client";

import Link from "next/link";
import { useState } from "react";
import {
  type LadderChallenge, type LadderPos, LeagueTable, parseGames, SocialStandings, type SocialRow, type Squad,
  type TableRow, type Tie,
} from "@/app/host/t/[id]/pb-formats";
import { Button, Card, cx, Notice, Pill } from "@/components/ui";
import { type MatchRow, sideName } from "@/lib/queries";
import { useRpc } from "@/lib/use-rpc";
import { rubberName, tieWhen } from "@/lib/league";

const score = (m: MatchRow | null | undefined) => (m?.sets.length ? m.sets.map((s) => s.join("-")).join(" ") : m?.status === "live" ? "Live" : "–");

export function SocialBoard({ format, rows, matches }: { format: string; rows: SocialRow[]; matches: MatchRow[] }) {
  const rounds = [...new Set(matches.map((m) => m.draw_round ?? 0))].sort((a, b) => b - a);
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        {format === "mexicano" ? "Mexicano: after round 1, 1st and 4th play 2nd and 3rd on each court." : "Americano: a new partner every round."}{" "}
        Your total is the points your side scored in every game you played.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4"><SocialStandings rows={rows} /></Card>
        <div className="space-y-3">
          {rounds.map((r) => (
            <div key={r} className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Round {r}</p>
              {matches.filter((m) => m.draw_round === r).map((m) => (
                <Link key={m.id} href={`/matches/${m.id}`} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:border-brand">
                  <span className="w-16 shrink-0 text-xs text-ink-3">{m.court}</span>
                  <span className="min-w-0 flex-1 truncate">{sideName(m, "a")} <span className="text-ink-3">v</span> {sideName(m, "b")}</span>
                  <span className="score text-base font-bold">{score(m)}</span>
                </Link>
              ))}
            </div>
          ))}
          {!rounds.length && <p className="text-sm text-ink-3">The first round hasn&apos;t been made yet.</p>}
        </div>
      </div>
    </div>
  );
}

export function LadderBoard({ categoryId, positions, challenges, mine, range, running }: {
  categoryId: string; positions: LadderPos[]; challenges: LadderChallenge[]; mine: string | null; range: number; running: boolean;
}) {
  const { run, busy, error } = useRpc();
  const [sets, setSets] = useState("");
  const list = [...positions].sort((a, b) => a.position - b.position);
  const name = (e: string) => positions.find((p) => p.entry_id === e)?.name ?? "Withdrawn";
  const myPos = list.find((p) => p.entry_id === mine)?.position ?? null;
  const open = challenges.filter((c) => c.status === "pending" || c.status === "accepted");
  const busyEntries = new Set(open.flatMap((c) => [c.challenger, c.challenged]));
  const myOpen = open.find((c) => c.challenger === mine || c.challenged === mine);
  return (
    <div className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      {myOpen && (
        <Notice tone="brand" title="Your challenge">
          <p>{name(myOpen.challenger)} challenged {name(myOpen.challenged)}.</p>
          {myOpen.status === "pending" && myOpen.challenged === mine && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button disabled={!!busy} onClick={() => void run("ladder_respond", { p_challenge: myOpen.id, p_accept: true })}>Accept</Button>
              <Button variant="secondary" disabled={!!busy} onClick={() => { if (window.confirm("Declining drops you one place. Decline?")) void run("ladder_respond", { p_challenge: myOpen.id, p_accept: false }); }}>Decline</Button>
            </div>
          )}
          {myOpen.status === "pending" && myOpen.challenger === mine && <p className="text-xs">Waiting for a reply by {new Date(myOpen.respond_by).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}. No reply and they drop one place.</p>}
          {myOpen.status === "accepted" && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm" placeholder={`${name(myOpen.challenger)} first, e.g. 11-7, 8-11, 11-6`}
                value={sets} onChange={(e) => setSets(e.target.value)} />
              <Button disabled={!!busy || !parseGames(sets)} onClick={async () => { const r = await run("ladder_report", { p_challenge: myOpen.id, p_sets: parseGames(sets) }); if (r.ok) setSets(""); }}>Report the score</Button>
            </div>
          )}
        </Notice>
      )}
      <Card className="divide-y divide-line">
        {list.map((p) => {
          const canChallenge = running && myPos !== null && !myOpen && p.position < myPos && myPos - p.position <= range && !busyEntries.has(p.entry_id);
          const ch = open.find((c) => c.challenger === p.entry_id || c.challenged === p.entry_id);
          return (
            <div key={p.entry_id} className={cx("flex items-center gap-3 px-4 py-2.5 text-sm", p.entry_id === mine && "bg-brand-soft")}>
              <span className="score w-7 text-xl font-bold text-ink-3">{p.position}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{p.name}{p.entry_id === mine && <span className="ml-1.5 text-xs font-normal text-brand">you</span>}</span>
              {ch && <Pill tone="warn">In a challenge</Pill>}
              {canChallenge && (
                <Button variant="secondary" className="min-h-9 px-3 text-sm" disabled={!!busy}
                  onClick={() => { if (window.confirm(`Challenge ${p.name}? They have a few days to reply.`)) void run("ladder_challenge", { p_category: categoryId, p_target: p.entry_id }); }}>Challenge</Button>
              )}
            </div>
          );
        })}
        {!list.length && <p className="px-4 py-3 text-sm text-ink-3">No one on the ladder yet.</p>}
      </Card>
      <p className="text-xs text-ink-3">Challenge up to {range} places above you. Win as the challenger and you take their place; everyone in between moves down one.</p>
      {challenges.some((c) => c.status === "played") && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-2">Recent challenges</summary>
          <ul className="mt-2 space-y-1 text-ink-2">
            {challenges.filter((c) => !open.includes(c)).slice(0, 20).map((c) => (
              <li key={c.id}>{name(c.challenger)} → {name(c.challenged)}: {c.status}{c.match_id && <> · <Link className="text-brand" href={`/matches/${c.match_id}`}>score</Link></>}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function LeagueBoard({ squads, ties, table }: { squads: Squad[]; ties: Tie[]; table: TableRow[] }) {
  const rounds = [...new Set(ties.map((t) => t.round))].sort((a, b) => a - b);
  const sq = (id: string) => squads.find((s) => s.id === id)?.name ?? "Squad";
  return (
    <div className="space-y-5">
      <Card className="p-4"><LeagueTable rows={table} /></Card>
      {rounds.map((r) => (
        <div key={r} className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Round {r}</p>
          {ties.filter((t) => t.round === r).map((t) => (
            <details key={t.id} className="rounded-xl border border-line px-3 py-2 text-sm">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 font-semibold">{sq(t.home)} <span className="score mx-1 text-lg">{t.summary.rubbers_home}–{t.summary.rubbers_away}</span> {sq(t.away)}</span>
                <span className="text-xs text-ink-3">{[tieWhen(t), t.court].filter(Boolean).join(" · ")}</span>
                {t.summary.winner ? <Pill tone="brand">{t.summary.winner === "home" ? sq(t.home) : t.summary.winner === "away" ? sq(t.away) : "Draw"}</Pill>
                  : t.rubbers.some((r) => r.match?.status === "live") ? <Pill tone="live">Live</Pill> : null}
              </summary>
              <ul className="mt-2 divide-y divide-line">
                {t.rubbers.map((ru) => (
                  <li key={ru.no} className="flex items-center gap-2 py-1.5">
                    <span className="w-32 shrink-0 text-xs text-ink-3">{rubberName(t.rubbers, ru)}</span>
                    <span className="min-w-0 flex-1 truncate">{ru.match ? (ru.kind === "DEC" && !ru.match.a2p ? `${sq(t.home)} v ${sq(t.away)}` : `${sideName(ru.match, "a")} v ${sideName(ru.match, "b")}`)
                      : ru.conceded ? `${ru.conceded === "h" ? sq(t.home) : sq(t.away)} couldn't field it` : "Players revealed at the court"}</span>
                    {ru.match && <Link href={`/matches/${ru.match.id}`} className="score font-bold">{score(ru.match)}</Link>}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ))}
    </div>
  );
}
