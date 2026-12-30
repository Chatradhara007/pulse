"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Card, cx, Notice, Pill } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

export type Clip = {
  id: string; rally_id: number; set_no: number; game_no: number; games: number[]; point_score: string;
  server: string | null; winner: string; leverage: string; won_set: boolean; won_match: boolean;
  duration_s: number; highlight_rank: number | null; storage_path: string;
};

const LINK_SECONDS = 300;      // a copied link stops working soon after

const MOMENT: Record<string, string> = { golden_point: "Golden point", break_point: "Break point", "30_40": "Break point", tiebreak: "Tie-break" };
const moment = (c: Clip) => (c.won_match ? "Match point won" : c.won_set ? "Set won" : MOMENT[c.leverage] ?? null);
const score = (c: Clip) => `games ${c.games.join("-")}, at ${c.point_score.replace(" TB", "")}`;

/** Every point as a clip, highlights first. Files are private: a short-lived link is made
 *  when a clip is opened, and only for people the database allows. */
export function MatchClips({ matchId, clips, teams, inMatch }: {
  matchId: string; clips: Clip[]; teams: { A: string; B: string }; inMatch: boolean;
}) {
  const top = clips.filter((c) => c.highlight_rank).sort((a, b) => a.highlight_rank! - b.highlight_rank!);
  const [tab, setTab] = useState<"top" | "all">(top.length ? "top" : "all");
  const [open, setOpen] = useState<Clip | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const player = useRef<HTMLDivElement>(null);
  const wanted = useRef<string | null>(null);

  const log = (kind: "open" | "play" | "share") => { if (inMatch) void createClient().rpc("log_report_use", { p_match: matchId, p_kind: kind }).then(() => {}); };
  useEffect(() => { if (inMatch) void createClient().rpc("log_report_use", { p_match: matchId, p_kind: "open" }).then(() => {}); }, [inMatch, matchId]);

  async function show(c: Clip) {
    wanted.current = c.id;
    setOpen(c); setUrl(null); setErr(null);
    player.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const { data, error } = await createClient().storage.from("match-clips").createSignedUrl(c.storage_path, LINK_SECONDS);
    if (wanted.current !== c.id) return;                 // another clip was tapped meanwhile
    if (error || !data) { setErr("This clip isn't available any more. Reload the page."); return; }
    setUrl(data.signedUrl);
    log("play");
  }

  async function share(c: Clip) {
    if (!url) return;
    setSharing(true); setErr(null);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("expired");
      const file = new File([await res.blob()], `pulse-set${c.set_no}-point${c.rally_id + 1}.mp4`, { type: "video/mp4" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "PULSE" });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file); a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
      log("share");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr("Couldn't get the clip. Open it again and retry.");   // AbortError = they closed the share sheet
    } finally { setSharing(false); }
  }

  const list = tab === "top" ? top : clips;
  return (
    <Card className="overflow-hidden">
      <div ref={player} className="scroll-mt-20">
        {open && (
          <div>
            <div className="aspect-video bg-black">
              {url && <video key={url} src={url} className="h-full w-full" controls autoPlay playsInline muted />}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <p className="min-w-0 text-sm"><b>Point to {teams[open.winner as "A" | "B"]}</b><span className="block text-ink-2">Set {open.set_no}, {score(open)}</span></p>
              {inMatch && <Button variant="secondary" disabled={!url || sharing} onClick={() => void share(open)}>{sharing ? "Preparing…" : "Share clip"}</Button>}
            </div>
          </div>
        )}
        {err && <div className="p-3"><Notice tone="danger">{err}</Notice></div>}
      </div>

      <div className="flex gap-2 border-b border-line p-3" role="group" aria-label="Which clips">
        {([["top", `Highlights (${top.length})`], ["all", `Every point (${clips.length})`]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
            className={cx("min-h-10 rounded-full px-4 text-sm font-semibold", tab === k ? "bg-brand text-brand-ink" : "bg-surface-2 text-ink-2")}>{label}</button>
        ))}
      </div>
      <ul className="max-h-96 divide-y divide-line overflow-y-auto">
        {list.map((c) => {
          const tag = moment(c);
          return (
            <li key={c.id}>
              <button type="button" onClick={() => void show(c)} aria-current={open?.id === c.id}
                className={cx("flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-surface-2", open?.id === c.id && "bg-brand-soft")}>
                <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-brand" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">Point to {teams[c.winner as "A" | "B"]}</span>
                  <span className="block text-xs text-ink-3">Set {c.set_no}, {score(c)}</span>
                </span>
                {tag && <Pill tone="brand">{tag}</Pill>}
                <span className="score w-9 shrink-0 text-right text-ink-3">{Math.round(c.duration_s)}s</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
