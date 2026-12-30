"""One whole job on simulated footage: score log + detections + video -> stats and clips."""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from pulse_vision import worker  # noqa: E402
from pulse_vision.court import Calibration  # noqa: E402
from test_pipeline import CAL, simulate  # noqa: E402
from test_sync import BO3, Scorer  # noqa: E402

SIDES = {"A": {"left_slot": "a2", "right_slot": "a1"}, "B": {"left_slot": "b1", "right_slot": "b2"}}
LENGTH = 600.0


@pytest.fixture(scope="module")
def job(tmp_path_factory):
    media = tmp_path_factory.mktemp("media")
    rng = np.random.default_rng(3)
    play, t = [], 40.0
    while t < LENGTH - 40:                                    # irregular, like a real match
        end = t + rng.uniform(6, 16)
        play.append((t, end))
        t = end + rng.uniform(9, 24)
    s, winners = Scorer(BO3), []
    for a, b in play:
        side = "a" if rng.random() < .5 else "b"
        s.point(side, b + rng.uniform(.6, 1.8), delay=70 if len(winners) in (4, 5) else 0)
        winners.append(side.upper())
    _, _, det, _ = simulate(LENGTH, play=play)
    video = media / "raw" / "m1" / "original.mp4"
    video.parent.mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color=c=green:size=640x360:rate=5:duration={LENGTH}",
                    "-preset", "ultrafast", str(video)], check=True)
    st = video.stat()
    work = media / "work" / "m1"
    work.mkdir(parents=True)
    (work / f"detections-{st.st_size}-{int(st.st_mtime)}-yolo.jsonl").write_text(det)
    cal = Calibration.load(CAL).to_contract("00000000-0000-0000-0000-000000000001", "test0000", "t")
    return media, {"job_id": "j", "match_id": "m1", "video_uri": "storage://raw/m1/original.mp4", "near_team": "A",
                   "first_point_end_s": None, "final_sets": s.sets, "rules": BO3, "sides": SIDES, "all_agreed": True,
                   "calibration": cal, "events": s.events}, play, winners


@pytest.fixture(autouse=True)
def demo_frame_size(monkeypatch):
    # the simulated detections use the Deccan demo frame, the video is small to keep this fast
    monkeypatch.setattr(worker, "probe", lambda v: (*Calibration.load(CAL).image_size, 5.0, LENGTH))


needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")


@needs_ffmpeg
def test_job(job):
    media, j, play, winners = job
    stages, files = [], {}
    a, rows = worker.run_job(j, media, "yolo.pt", None, stages.append, lambda p, f: files.__setitem__(p, f.stat().st_size))
    assert len(rows) == len(play) == len(files) and all(files.values())
    assert [r["winner"] for r in rows] == winners
    assert sorted(r["highlight_rank"] for r in rows if r["highlight_rank"]) == list(range(1, 9))
    # each clip holds the whole rally (3 s of slack at most, the plan's tolerance)
    pts = __import__("json").loads((media / "work/m1/points.json").read_text())
    assert np.mean([abs(p["end_s"] - e) <= 3 for p, (_, e) in zip(pts, play)]) >= .95
    assert {p["slot"] for p in a["players"].values()} == {"a1", "a2", "b1", "b2"}
    assert a["players"]["A-right"]["slot"] == "a1" and all(p["enough_data"] for p in a["players"].values())
    assert "video" not in a and a["rally_summary"]["count"] == len(play)
    assert not any(f.suffix == ".mp4" for f in (media / "work/m1").rglob("*"))


@needs_ffmpeg
def test_no_clips_without_everyones_consent(job):
    media, j, *_ = job
    a, rows = worker.run_job({**j, "all_agreed": False}, media, "yolo.pt", None, lambda s: None,
                             lambda *_: pytest.fail("a clip was uploaded"))
    assert rows == [] and a["players"]


def test_recording_must_be_inside_the_media_folder(tmp_path):
    (tmp_path / "media").mkdir()
    (tmp_path / "secret.mp4").write_text("x")
    for uri in ("storage://../secret.mp4", "https://example.com/v.mp4", "storage://raw/none.mp4"):
        with pytest.raises(worker.JobError):
            worker.local_video(uri, tmp_path / "media")


class FakeApi:
    def __init__(self, job):
        self.job, self.calls, self.deleted = job, [], []

    def empty_trash(self): return 0
    def upload(self, path, file): pass
    def delete_files(self, paths): self.deleted += paths

    def rpc(self, fn, **a):
        self.calls.append((fn, a))
        return self.job if fn == "claim_vision_job" else None


def test_host_gets_a_plain_reason(job, monkeypatch):
    media, j, *_ = job
    api = FakeApi({**j, "video_uri": "storage://raw/nope.mp4"})
    assert worker.work_once(api, media, "yolo.pt", None, "w")
    assert "not on the PULSE computer yet" in api.calls[-1][1]["p_error"]

    def boom(*_):
        raise KeyError("internal detail")
    monkeypatch.setattr(worker, "run_job", boom)
    api = FakeApi(j)
    worker.work_once(api, media, "yolo.pt", None, "w")
    assert "internal" not in api.calls[-1][1]["p_error"]                 # details stay in the log
