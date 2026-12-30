"""Turns requested match reports into stats and clips. Runs on the computer with the GPU.

    set SUPABASE_URL=https://<project>.supabase.co
    set SUPABASE_SERVICE_ROLE_KEY=<service role key>       (secret: only on this computer)
    set PULSE_MEDIA=E:\\pulse-media                         (recordings; see docs/CAPTURE_GUIDE.md)
    python -m pulse_vision.worker --model yolo11m.pt --device 0 [--once]

For each job: detect players -> movement -> put the score on the video -> stats for the match
itself -> cut clips (only when all four players agreed) -> upload -> publish in one step.
Work files stay in PULSE_MEDIA/work/<match>, so a re-run skips the slow detection.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import numpy as np

from . import analyze, clips, sync
from .court import Calibration
from .settings import code_version, config

BUCKET = "match-clips"


class JobError(ValueError):
    """A reason the host can act on. Shown to them as is."""


class Pulse:
    """The few Supabase calls the worker needs."""

    def __init__(self, url: str, key: str):
        self.url, self.key = url.rstrip("/"), key

    def _call(self, method: str, path: str, body: bytes | None = None, ctype: str = "application/json", **headers):
        req = urllib.request.Request(f"{self.url}{path}", data=body, method=method, headers={
            "apikey": self.key, "Authorization": f"Bearer {self.key}", "Content-Type": ctype, **headers})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path.split('?')[0]}: {e.code} {e.read().decode(errors='replace')[:300]}") from None
        return json.loads(raw) if raw else None

    def rpc(self, fn: str, **args):
        return self._call("POST", f"/rest/v1/rpc/{fn}", json.dumps(args).encode())

    def upload(self, path: str, file: Path) -> None:
        self._call("POST", f"/storage/v1/object/{BUCKET}/{path}", file.read_bytes(), "video/mp4", **{"x-upsert": "true"})

    def delete_files(self, paths: list[str]) -> None:
        if paths:
            self._call("DELETE", f"/storage/v1/object/{BUCKET}", json.dumps({"prefixes": paths}).encode())

    def empty_trash(self) -> int:
        """Delete the files of clips that no longer exist (withdrawn consent, a re-run)."""
        rows = self._call("GET", "/rest/v1/vision_trash?select=storage_path&limit=200") or []
        paths = [r["storage_path"] for r in rows]
        self.delete_files(paths)                       # only forgotten below if this worked
        for p in paths:
            self._call("DELETE", f"/rest/v1/vision_trash?storage_path=eq.{urllib.parse.quote(p, safe='')}")
        return len(paths)


def local_video(uri: str, media: Path) -> Path:
    """storage://raw/<match>/original.mp4 -> a file under PULSE_MEDIA, and never outside it."""
    if not uri.startswith("storage://"):
        raise JobError("The recording must be on the PULSE computer. Copy the file there and choose that option.")
    f = (media / uri.removeprefix("storage://")).resolve()
    if not f.is_relative_to(media.resolve()):
        raise JobError("That recording path is not allowed.")
    if not f.is_file():
        raise JobError(f"The recording is not on the PULSE computer yet ({uri.removeprefix('storage://')}).")
    return f


def probe(video: Path) -> tuple[int, int, float, float]:
    import cv2
    cap = cv2.VideoCapture(str(video))
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps, n = cap.get(cv2.CAP_PROP_FPS), cap.get(cv2.CAP_PROP_FRAME_COUNT)
    cap.release()
    if not w or not fps or not n:
        raise JobError("The recording can't be opened. Copy it again from the camera.")
    return w, h, fps, n / fps


def movement_per_point(folder: Path, points: list[sync.Point]) -> list[float]:
    """Metres run by all four players in each point, from positions.csv."""
    import csv
    tracks: dict[str, list[tuple[float, float, float]]] = {}
    with open(folder / "positions.csv", newline="") as f:
        for r in csv.DictReader(f):
            tracks.setdefault(r["player"], []).append((float(r["t"]), float(r["x_m"]), float(r["y_m"])))
    total = np.zeros(len(points))
    for rows in tracks.values():
        a = np.array(rows)
        step = np.hypot(np.diff(a[:, 1]), np.diff(a[:, 2]))
        step[np.diff(a[:, 0]) > config()["movement"]["max_gap_s"]] = 0
        for i, p in enumerate(points):
            total[i] += step[(a[1:, 0] >= p.start_s) & (a[1:, 0] <= p.end_s)].sum()
    return total.tolist()


def run_job(job: dict, media: Path, model: str, device: str | None, stage, upload) -> tuple[dict, list[dict]]:
    """Returns (analysis, clip rows). `stage(name)` reports progress, `upload(path, file)` stores a clip."""
    match, cal_json = job["match_id"], job["calibration"]
    video = local_video(job["video_uri"], media)
    w, h, fps, duration = probe(video)
    work = media / "work" / match
    work.mkdir(parents=True, exist_ok=True)

    # The score log is checked first: no point spending GPU time on a match we can't place.
    points, info = sync.points_from_events(job["events"], job["final_sets"], job["rules"])
    if len(points) < 10:
        raise JobError("Every point needs a tap to make clips. This match was scored by games only.")

    cal = Calibration.from_contract(cal_json, w, h)

    st = video.stat()
    key = f"{st.st_size}-{int(st.st_mtime)}-{Path(model).stem}"
    det = work / f"detections-{key}.jsonl"
    if not det.exists():
        stage("finding the players")
        from . import detect
        tmp = det.with_suffix(".part")
        detect.main([str(video), "--model", model, "--out", str(tmp)] + (["--device", device] if device else []))
        tmp.replace(det)                               # a stopped run never leaves half a file behind

    stage("measuring movement")
    first = analyze.run(det, cal, work / "whole", near_team=job["near_team"], sides=job["sides"], match_id=match)
    stage("matching the score to the video")
    rallies = [(r["start_s"], r["end_s"]) for r in first["rallies"]]
    q = sync.align(points, rallies, duration, float(job["first_point_end_s"]) if job["first_point_end_s"] is not None else None)

    # Stats cover the match itself: no warm-up, no handshakes.
    stage("measuring movement")
    a = analyze.run(det, cal, work / "match", near_team=job["near_team"], sides=job["sides"], match_id=match,
                    window=(points[0].start_s, points[-1].end_s))
    a["quality"] = {**a["quality"], "sync": q, "taps": info, "code": code_version(), "config": config()["version"]}
    a["rally_summary"] = {"count": len(points),
                          "avg_length_s": round(float(np.mean([p.end_s - p.start_s for p in points if not p.start_estimated] or [0])), 1) or None}
    for k in ("video", "rallies"):
        a.pop(k, None)                                 # file names and raw timings are of no use to the website
    (work / "points.json").write_text(json.dumps(sync.to_json(points), indent=1))
    (work / "rally_sync.v1.json").write_text(json.dumps(sync.rally_rows(points, fps)))

    rows: list[dict] = []
    if job["all_agreed"]:
        rank = clips.highlights(points, movement_per_point(work / "match", points))
        run = uuid.uuid4().hex[:12]                    # a new folder per run: old files are deleted by path
        with tempfile.TemporaryDirectory(dir=work) as d:
            for i, p in enumerate(points):
                if i % 10 == 0:
                    stage(f"cutting clips {i} of {len(points)}")
                f = Path(d) / f"{p.rally_id}.mp4"
                c0, c1 = clips.cut(video, p.start_s, p.end_s, f, duration)
                path = f"{match}/{run}/{p.rally_id}.mp4"
                upload(path, f)
                f.unlink()
                rows.append({"rally_id": p.rally_id, "set_no": p.set, "game_no": p.game, "games": list(p.games),
                             "point_score": p.point_score, "server": p.server, "winner": p.winner, "leverage": p.leverage,
                             "won_set": p.won_set, "won_match": p.won_match, "duration_s": round(c1 - c0, 2),
                             "highlight_rank": rank[i], "storage_path": path})
    return a, rows


class Heartbeat:
    """Tells PULSE every minute that this worker is alive, during hour-long steps too."""

    def __init__(self, api: Pulse, job: str, worker: str):
        self.api, self.job, self.worker, self.name = api, job, worker, "starting"
        self._stop = threading.Event()
        self._t = threading.Thread(target=self._loop, daemon=True)

    def _send(self):
        self.api.rpc("progress_vision_job", p_job=self.job, p_worker=self.worker, p_stage=self.name)

    def _loop(self):
        while not self._stop.wait(60):
            try:
                self._send()
            except Exception as e:                      # a short network drop must not end the job
                print(f"  heartbeat: {e}", flush=True)

    def stage(self, name: str):
        self.name = name
        print(f"  {name}", flush=True)
        self._send()                                    # raises if another worker took over

    def __enter__(self):
        self._t.start()
        return self

    def __exit__(self, *_):
        self._stop.set()
        self._t.join(timeout=5)


def work_once(api: Pulse, media: Path, model: str, device: str | None, worker: str) -> bool:
    api.empty_trash()
    job = api.rpc("claim_vision_job", p_worker=worker)
    if not job:
        return False
    print(f"Match {job['match_id']}", flush=True)
    t0, uploaded = time.time(), []

    def upload(path: str, file: Path):
        api.upload(path, file)
        uploaded.append(path)

    with Heartbeat(api, job["job_id"], worker) as hb:
        try:
            a, rows = run_job(job, media, model, device, hb.stage, upload)
            a["quality"]["processing_minutes"] = round((time.time() - t0) / 60, 1)
            api.rpc("finish_vision_job", p_job=job["job_id"], p_worker=worker, p_analysis=a, p_clips=rows)
            print(f"  done in {a['quality']['processing_minutes']} min, {len(rows)} clips", flush=True)
        except Exception as e:
            plain = isinstance(e, (JobError, sync.SyncError))
            if not plain:
                traceback.print_exc()
            for undo in (lambda: api.delete_files(uploaded),
                         lambda: api.rpc("progress_vision_job", p_job=job["job_id"], p_worker=worker, p_stage=hb.name,
                                         p_error=str(e) if plain else "Something went wrong on the PULSE computer. The details are in its log.")):
                try:
                    undo()
                except Exception as e2:
                    print(f"  clean-up: {e2}", flush=True)
    return True


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", required=True)
    ap.add_argument("--device", default=None)
    ap.add_argument("--once", action="store_true", help="do the waiting jobs and stop")
    a = ap.parse_args(argv)
    for out in (sys.stdout, sys.stderr):               # on Windows a log file can't take every character
        if hasattr(out, "reconfigure"):
            out.reconfigure(errors="replace")
    env = {k: os.environ.get(k) for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "PULSE_MEDIA")}
    if not all(env.values()):
        sys.exit("Set these first: " + ", ".join(k for k, v in env.items() if not v))
    if not shutil.which("ffmpeg"):
        sys.exit("Install ffmpeg first.")
    media = Path(env["PULSE_MEDIA"])
    if not media.is_dir():
        sys.exit(f"PULSE_MEDIA is not a folder: {media}")
    api, worker = Pulse(env["SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"]), f"{socket.gethostname()}-{uuid.uuid4().hex[:6]}"
    print("Waiting for match reports. Ctrl+C to stop.", flush=True)
    while True:
        try:
            busy = work_once(api, media, a.model, a.device, worker)
        except (RuntimeError, OSError) as e:            # PULSE unreachable: try again later
            print(f"PULSE did not answer: {e}", flush=True)
            if a.once:
                sys.exit(1)
            busy = False
        if not busy:
            if a.once:
                return
            time.sleep(20)


if __name__ == "__main__":
    main()
