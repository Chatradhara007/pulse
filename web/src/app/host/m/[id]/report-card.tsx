"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ButtonLink, Card, cx, Field, inputCls, Notice, Pill } from "@/components/ui";
import type { Json } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/client";

export type VideoJob = { status: string; stage: string; error: string | null; near_team: string; first_point_end_s: number | null } | null;

/** "12:40" or "760" -> seconds. Null = not a time. */
export function toSeconds(v: string): number | null {
  const m = /^(?:(?:(\d+):)?(\d{1,2}):)?(\d+(?:\.\d+)?)$/.exec(v.trim());
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3]) : null;
}

/** The host asks for a match report once the recording is on the PULSE computer. */
export function ReportCard({ matchId, teams, court, job }: {
  matchId: string; teams: { A: string; B: string };
  court: { id: string; name: string; calibrated: boolean } | null; job: VideoJob;
}) {
  const router = useRouter();
  const [near, setNear] = useState<string | null>(job?.near_team ?? null);
  const [first, setFirst] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = job?.status === "queued" || job?.status === "running";

  useEffect(() => {
    if (!waiting) return;
    const iv = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(iv);
  }, [waiting, router]);

  async function ask() {
    const secs = first.trim() ? toSeconds(first) : null;
    if (first.trim() && secs == null) { setErr("Write the time as minutes:seconds, like 12:40."); return; }
    setBusy(true); setErr(null);
    const { error } = await createClient().rpc("request_match_report", {
      p_match: matchId, p_near_team: near!, p_video_uri: `storage://raw/${matchId}/original.mp4`, p_first_point_end_s: secs ?? undefined,
    });
    setBusy(false);
    if (error) setErr(error.message); else router.refresh();
  }

  async function calibrate(file: File | undefined) {
    if (!file || !court) return;
    setErr(null);
    let cal: Json;
    try { cal = JSON.parse(await file.text()) as Json; } catch { setErr("That isn't a calibration file."); return; }
    const { error } = await createClient().rpc("set_court_calibration", { p_court: court.id, p_calibration: cal });
    if (error) setErr(error.message); else router.refresh();
  }

  return (
    <Card className="space-y-4 p-4" data-testid="report-card">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">Match report from video</p>
        {job && <Pill tone={job.status === "done" ? "brand" : job.status === "failed" ? "danger" : "warn"}>
          {{ queued: "Waiting", running: "Working", done: "Ready", failed: "Stopped" }[job.status] ?? job.status}</Pill>}
      </div>
      {job?.status === "queued" && <p className="text-sm text-ink-2">It starts when the PULSE computer is on.</p>}
      {job?.status === "running" && <p className="text-sm text-ink-2">Now: {job.stage}.</p>}
      {job?.status === "failed" && <Notice tone="danger">{job.error}</Notice>}
      {job?.status === "done" && <ButtonLink href={`/matches/${matchId}#report`} variant="secondary">Open the report</ButtonLink>}
      {err && <Notice tone="danger">{err}</Notice>}

      {!court ? <p className="text-sm text-ink-2">Set this match&apos;s court first.</p> : !court.calibrated ? (
        <div className="space-y-2 text-sm">
          <p>The camera on <b>{court.name}</b> isn&apos;t calibrated. Upload the file made by the calibration tool.</p>
          <p className="text-xs text-ink-3">Court id for the tool: <code className="select-all break-all">{court.id}</code></p>
          <input type="file" accept="application/json,.json" aria-label="Calibration file" onChange={(e) => void calibrate(e.target.files?.[0])} />
        </div>
      ) : !waiting && (
        <>
          <p className="text-sm text-ink-2">First copy the recording to the PULSE computer as <code className="select-all break-all">raw/{matchId}/original.mp4</code> and save each player&apos;s side above.</p>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-semibold">Who was nearest the camera in the first game?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["A", "B"] as const).map((t) => (
                <button key={t} type="button" aria-pressed={near === t} onClick={() => setNear(t)}
                  className={cx("min-h-11 rounded-xl border px-2 text-sm font-semibold", near === t ? "border-brand bg-brand-soft text-brand" : "border-line")}>{teams[t]}</button>
              ))}
            </div>
          </fieldset>
          <Field label="When did the first point end? (optional)" hint="Time in the video, like 12:40. Only needed if PULSE asks for it.">
            <input className={inputCls} value={first} onChange={(e) => setFirst(e.target.value)} placeholder="12:40" />
          </Field>
          <Button disabled={!near || busy} onClick={() => void ask()}>{busy ? "Sending…" : job ? "Run again" : "Make the report"}</Button>
        </>
      )}
    </Card>
  );
}
