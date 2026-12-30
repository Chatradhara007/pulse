"""A made-up match with known answers: who is who after a change of ends, and what they are told."""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ma import analyse, players  # noqa: E402
from ma.court import Calibration  # noqa: E402
from ma.shots import N_FEATURES, features, pick  # noqa: E402

CAL = Calibration.load(Path(__file__).resolve().parents[1] / "calibrations/cal_pro.json")
FPS, T = 30, 3600
HOME = np.array([[2.5, 4.], [7.5, 4.], [7.5, 16.], [2.5, 16.]])      # numbered by each player's own left, right


@pytest.fixture(scope="module")
def made():
    """2 minutes. At 60 s everybody leaves for 5 s and the pairs come back on the other side. Player 0 lags behind player 1."""
    rng = np.random.default_rng(0)
    rows, nid = [], 0
    looks = rng.uniform(60, 200, (4, 24))
    truth = np.full((4, T, 2), np.nan)
    for k in range(4):
        t = np.arange(T)
        p = HOME[k] + np.c_[np.sin(t / 40 + k), .8 * np.sin(t / 55 + 2 * k)]
        if k == 1:
            p[:, 1] += 4.5                                   # at the net while player 0 stays back
        p[1800:] = [10, 20] - p[1800:]
        for a, b in ((0, 700), (712, 1800), (1950, 2800), (2830, T)):      # lost and found again
            nid += 1
            px = CAL.to_pixels(p[a:b])
            h = np.abs(CAL.to_pixels(p[a:b] + [0, .01])[:, 1] - px[:, 1]) * 100 * .9 + 60
            for n in range(a, b):
                x, y = px[n - a]; w = h[n - a]
                kp = np.zeros((17, 3)); kp[:, 0] = x; kp[:, 1] = np.linspace(y - w, y, 17); kp[15:, 1] = y - .03 * w; kp[:, 2] = .9
                rows.append((n, nid, x - w / 5, y - w, x + w / 5, y, *kp.reshape(-1), *(looks[k] + rng.normal(0, 6, 24)), k))
            truth[k, a:b] = p[a:b]
    r = np.array(rows)
    d = {"t": np.arange(T) / FPS, "ball": np.zeros((T, 3)), "frame": r[:, 0].astype(int), "id": r[:, 1].astype(int), "box": r[:, 2:6],
         "kp": r[:, 6:57].reshape(-1, 17, 3), "look": r[:, 57:81], "size": np.array([1920, 1080]), "fps": np.array(30.)}
    return d, r[:, 81].astype(int), truth


def test_same_people_after_changing_ends(made):
    d, who, _ = made
    j = players.join(d, CAL)
    assert (j["player"] == who).mean() > .99
    assert len(j["swaps"]) == 1 and abs(j["swaps"][0] - 1875) < 150


def test_distance_and_pair_mistake(made):
    d, who, truth = made
    j = players.join(d, CAL)
    P = analyse.paths(d, j)
    got = np.nansum(np.hypot(*np.moveaxis(np.diff(P[0], axis=0), -1, 0))); real = np.nansum(np.hypot(*np.moveaxis(np.diff(truth[0], axis=0), -1, 0)))
    assert abs(got / real - 1) < .1
    ids = {(int(w), int(n)): int(i) for w, n, i in zip(who, d["frame"], d["id"])}
    hits = []
    for r in range(6):
        for i, k in enumerate((0, 2, 1, 3, 0, 2)):
            f = 220 + r * 250 + i * 30
            hits.append({"frame": f, "id": ids[k, f], "shot": "serve" if i == 0 else "forehand", "score": .9, "sure": .9, "foot": [0, 0]})
    a = analyse.run(d, j, hits, CAL)
    assert a["rallies"] == 6 and [p["shots"]["total"] for p in a["players"]] == [12, 6, 12, 6]
    kinds = [{m["kind"] for m in p["mistakes"]} for p in a["players"]]
    assert "split_pair" in kinds[0] and "split_pair" not in kinds[1]         # the one behind is told, not the one at the net
    assert a["players"][1]["shots"]["by_type"] == {"volley forehand": 6}
    assert a["players"][2]["shots"]["unclear"] == 6                          # no ball seen: says unclear, never guesses


def test_one_ball_one_hit():
    tr = lambda i: {"id": i, "f0": 0, "box": np.ones((50, 4))}
    s = np.zeros(50); s[20] = .9; q = np.zeros(50); q[24] = .8; cls = np.full((5, 50), .2)
    assert [h["id"] for h in pick([(tr(1), s, cls), (tr(2), q, cls)], .5)] == [1]


def test_features_do_not_depend_on_place_or_size():
    rng = np.random.default_rng(1)
    kp, box, ball = rng.uniform(100, 200, (40, 17, 3)), np.tile([100., 80, 200, 260], (40, 1)), np.c_[rng.uniform(100, 200, (40, 2)), np.ones(40)]
    kp2, ball2 = kp.copy(), ball.copy(); kp2[..., :2] = kp[..., :2] * 2 + 300; ball2[:, :2] = ball[:, :2] * 2 + 300
    a, b = features(kp, box, ball), features(kp2, box * 2 + 300, ball2)
    assert a.shape == (40, N_FEATURES) and np.allclose(a, b, atol=1e-4)


def test_score_decides_winner_or_error(made):
    d, who, _ = made
    j = players.join(d, CAL)
    ids = {(int(w), int(n)): int(i) for w, n, i in zip(who, d["frame"], d["id"])}
    hits = [{"frame": f, "id": ids[k, f], "shot": s, "score": .9, "sure": .9, "foot": [0, 0]}
            for f, k, s in ((200, 0, "serve"), (240, 2, "forehand"), (280, 1, "overhead"), (400, 0, "serve"), (440, 3, "backhand"))]
    a = analyse.run(d, j, hits, CAL, points=[(11., "A"), (16., "A")])
    assert [r["hits"][-1]["end"] for r in a["rally_list"]] == ["winner", "out or into the glass"]
    assert sum(map(sum, a["players"][1]["shots"]["map"]["winners"])) == 1 and sum(map(sum, a["players"][3]["shots"]["map"]["errors"])) == 1
    assert a["players"][3]["shots"]["kept_in_play"] == 0 and a["players"][0]["shots"]["share_of_pair"] == .667 and a["longest_rally"]["hits"] == 3
    assert a["players"][1]["shots"]["winners"] == 1 and a["players"][3]["shots"]["out"] == 1


def test_short_clip_finishes(made):
    d, who, _ = made
    m = d["frame"] < 400
    c = {**d, "t": d["t"][:400], "ball": d["ball"][:400], **{k: d[k][m] for k in ("frame", "id", "box", "kp", "look")}}
    assert (players.join(c, CAL)["player"] == who[m]).all()
