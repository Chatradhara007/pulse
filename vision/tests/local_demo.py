"""Puts a simulated filmed match on the LOCAL website (used by web/e2e/match-report.spec.ts).

    python vision/tests/local_demo.py setup <media folder>     tournament, scored match, recording, calibration.json
    python vision/tests/local_demo.py work <media folder>      runs the real worker once on the waiting job
    python vision/tests/local_demo.py cleanup <media folder>   removes everything setup made

It only talks to the local Supabase container; there is no way to point it at another database.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from pulse_vision import worker  # noqa: E402
from pulse_vision.court import Calibration  # noqa: E402
from test_pipeline import CAL, simulate  # noqa: E402
from test_sync import BO3, Scorer  # noqa: E402

LOCAL = "http://127.0.0.1:54321"
T, C, M, COURT, LIVE = (f"0f11ed00-0000-4000-8000-00000000000{i}" for i in range(1, 6))
PLAYERS = ("p11", "p14", "p20", "p26")
LENGTH = 420.0


def psql(sql: str) -> str:
    return subprocess.run(["docker", "exec", "-i", "supabase_db_pulse", "psql", "-U", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-1"],
                          input=sql, capture_output=True, text=True, check=True, encoding="utf8").stdout.strip()


def q(v) -> str:
    return "'" + (v if isinstance(v, str) else json.dumps(v)).replace("'", "''") + "'"


def setup(media: Path) -> None:
    rng = np.random.default_rng(3)
    play, t = [], 40.0
    while t < LENGTH - 40:
        end = t + rng.uniform(6, 14)
        play.append((t, end))
        t = end + rng.uniform(9, 18)
    s = Scorer(BO3)
    for _, b in play:
        s.point("a" if rng.random() < .5 else "b", b + rng.uniform(.6, 1.8))
    _, _, det, _ = simulate(LENGTH, play=play)

    cal = Calibration.load(CAL)
    w, h = cal.image_size
    video = media / "raw" / M / "original.mp4"
    video.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size={w + w % 2}x{h}:rate=5:duration={LENGTH}",
                    "-pix_fmt", "yuv420p", "-preset", "ultrafast", str(video)], check=True)
    st, work = video.stat(), media / "work" / M
    work.mkdir(parents=True, exist_ok=True)
    (work / f"detections-{st.st_size}-{int(st.st_mtime)}-simulated.jsonl").write_text(det)
    (media / "calibration.json").write_text(json.dumps(cal.to_contract(COURT, "test0000", "local-demo")))

    ids = {p: psql(f"select p.id from public.players p join auth.users u on u.id = p.user_id where u.email = '{p}@pulse.test'") for p in PLAYERS}
    if psql(f"select 1 from public.players where id in ({','.join(map(q, ids.values()))}) and (video_consent or dossier_public)"):
        sys.exit("A demo player already has video settings on. cleanup would switch them off, so stopping here.")
    a1, a2, b1, b2 = (ids[p] for p in PLAYERS)
    values = ",\n".join(f"('{M}', gen_random_uuid(), gen_random_uuid(), {q(e['kind'])}, {q(e['payload'])}, {q(e['before'])}, {e['after_version']}, false, {q(e['at'])})"
                        for e in s.events)
    # Copies of a seeded host1 tournament and category, so every required column has a sane value.
    psql(f"""
insert into public.tournaments select (jsonb_populate_record(t, jsonb_build_object('id', '{T}', 'name', 'Filmed Demo Cup', 'status', 'live', 'recognised', false))).*
  from public.tournaments t join auth.users u on u.id = t.host_user
 where t.sport = 'padel' and u.email = 'host1@pulse.test' order by t.created_at limit 1;
insert into public.tournament_categories select (jsonb_populate_record(c, jsonb_build_object('id', '{C}', 'tournament_id', '{T}'))).*
  from public.tournament_categories c join public.tournaments t on t.id = c.tournament_id join auth.users u on u.id = t.host_user
 where t.sport = 'padel' and u.email = 'host1@pulse.test' and t.id <> '{T}' limit 1;
insert into public.tournament_courts (id, tournament_id, name) values ('{COURT}', '{T}', 'Filmed Court');
insert into public.matches (id, tournament_id, category_id, court, court_id, played_on, a1, a2, b1, b2, a1_side, a2_side, b1_side, b2_side,
                            status, sets, result, winner, scoring, version)
values ('{M}', '{T}', '{C}', 'Filmed Court', '{COURT}', current_date, '{a1}', '{a2}', '{b1}', '{b2}', 'D', 'R', 'R', 'D',
        'final', {q(s.sets)}, 'retired', 'a', null, {s.v});
insert into public.matches (id, tournament_id, category_id, court, played_on, a1, a2, b1, b2, status)
values ('{LIVE}', '{T}', '{C}', 'Live Court', current_date, '{a1}', '{a2}', '{b1}', '{b2}', 'live');
insert into public.score_events (match_id, client_id, device_id, kind, payload, before, after_version, undone, at) values {values};
""")
    print(json.dumps({"match": M, "live": LIVE, "tournament": T, "points": len(play), "players": ids}))


def work(media: Path) -> None:
    out = subprocess.run("npx supabase status -o env", shell=True, capture_output=True, text=True, cwd=ROOT.parent).stdout
    key = next(line.split("=", 1)[1].strip().strip('"') for line in out.splitlines() if line.startswith("SERVICE_ROLE_KEY="))
    os.environ.update(SUPABASE_URL=LOCAL, SUPABASE_SERVICE_ROLE_KEY=key, PULSE_MEDIA=str(media))
    worker.main(["--model", "simulated.pt", "--once"])


def cleanup(media: Path) -> None:
    emails = ",".join(f"'{p}@pulse.test'" for p in PLAYERS)
    # Only what setup and the test made. The clips' files go to vision_trash, which work() then empties.
    psql(f"""
delete from public.notifications where data ->> 'match_id' = '{M}';
delete from public.player_video_terms where player_id in (select p.id from public.players p join auth.users u on u.id = p.user_id where u.email in ({emails}));
update public.players p set video_consent = false, dossier_public = false from auth.users u where u.id = p.user_id and u.email in ({emails});
delete from public.vision_jobs where match_id = '{M}';
delete from public.match_clips where match_id = '{M}';
delete from public.matches where id in ('{M}', '{LIVE}');
delete from public.tournaments where id = '{T}';
""")
    work(media)


if __name__ == "__main__":
    {"setup": setup, "work": work, "cleanup": cleanup}[sys.argv[1]](Path(sys.argv[2]))
