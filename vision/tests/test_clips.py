"""Clips are cut where they should be, and highlights prefer the points that mattered."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pulse_vision import clips  # noqa: E402
from pulse_vision.sync import Point  # noqa: E402


def pt(i, start, end, leverage="none", **kw):
    return Point(rally_id=i, set=1, game=1, games=(0, 0), point_score="0-0", server="A", winner="A", leverage=leverage,
                 won_game=False, won_set=False, won_match=kw.pop("won_match", False), tap_s=0, start_s=start, end_s=end, **kw)


def test_highlights_rank():
    pts = [pt(i, i * 30, i * 30 + 6) for i in range(20)]
    pts[4] = pt(4, 120, 145)                                         # the longest rally
    pts[9] = pt(9, 270, 276, "break_point")
    pts[19] = pt(19, 570, 580, won_match=True)
    pts[12] = pt(12, 350, 360, start_estimated=True)                 # looks long, but that is a guess
    move = [20.0] * 20
    move[4] = 90
    r = clips.highlights(pts, move)
    assert sorted(x for x in r if x) == list(range(1, 9))
    assert {r[4], r[19]} == {1, 2} and r[9] == 3 and (r[12] is None or r[12] > 3)


def test_highlights_short_match():
    assert clips.highlights([pt(0, 0, 5)], [float("nan")]) == [1]


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_cut(tmp_path):
    src = tmp_path / "src.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30:duration=20",
                    "-f", "lavfi", "-i", "sine=duration=20", "-shortest", "-preset", "ultrafast", str(src)], check=True)
    out = tmp_path / "c" / "1.mp4"
    assert clips.cut(src, 5, 9, out, 20) == (3.0, 10.5)
    assert clips.cut(src, 1, 19.5, tmp_path / "c" / "2.mp4", 20) == (0.0, 20)      # never outside the video
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(out)],
                                     capture_output=True, text=True, check=True).stdout)
    assert [s["codec_type"] for s in info["streams"]] == ["video"]                 # no courtside talk
    assert info["streams"][0]["height"] == 720 and abs(float(info["format"]["duration"]) - 7.5) < 0.15
    with pytest.raises(RuntimeError):
        clips.cut(tmp_path / "missing.mp4", 0, 5, tmp_path / "x.mp4", 20)
