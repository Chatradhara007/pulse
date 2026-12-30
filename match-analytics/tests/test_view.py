"""A wide camera on the near glass: feet below the picture, people at the mesh, a closer look at the far half."""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from ma import players  # noqa: E402
from ma.court import Calibration  # noqa: E402
from ma.view import Camera  # noqa: E402

CAL = Calibration.load(ROOT / "calibrations/cal_levo_view.json")
CAM = Camera(CAL)


def test_camera_agrees_with_the_floor():
    p = np.array([[2., 4.], [5., 10.], [8., 18.]])
    px = CAM.pixels(np.c_[p, np.zeros(3)])
    assert CAM.ok and np.abs(CAL.to_court(px) - p).max() < .4
    up = CAM.pixels(np.c_[p, np.full(3, 1.4)])
    assert np.allclose(CAM.floor(up, 1.4), p, atol=1e-6)
    assert np.isnan(CAM.floor([[640, -5000]], 1.4)).all()                    # looking at the sky: no place on the floor


def test_what_is_out_of_the_picture():
    assert 2 < CAM.lost(0) < 2.8 and .8 < CAM.lost(1.75) < 1.5
    assert CAM.lost(0, CAM.best_tilt()) < CAM.lost(0)
    x0, y0, x1, y1 = CAM.far_half()
    assert 0 <= x0 < x1 <= 1280 and 0 <= y0 < y1 <= 720 and x1 - x0 < 640
    assert Camera(Calibration.load(ROOT / "calibrations/cal_pro.json")).far_half() is None


def test_feet_below_the_picture():
    y = np.linspace(1.5, 6, 300); n = len(y); xyz = lambda z: np.c_[np.full(n, 3.), y, np.full(n, z)]
    kp = np.zeros((n, 17, 3)); kp[..., 2] = .9
    for j, z in ((5, 1.3), (6, 1.3), (11, .9), (12, .9), (15, .05), (16, .05)):
        kp[:, j, :2] = CAM.pixels(xyz(z))
    foot = CAM.pixels(xyz(0)); cut = foot[:, 1] > 720
    kp[cut, 15:17, 2] = .1; kp[..., 2][kp[..., 1] > 720] = .1
    top = CAM.pixels(xyz(1.75)); low = np.minimum(foot[:, 1], 720)              # the box goes round the visible part only
    x = top[:, 0] + (foot[:, 0] - top[:, 0]) * (low - top[:, 1]) / (foot[:, 1] - top[:, 1])
    box = np.c_[np.minimum(top[:, 0], x) - 25, top[:, 1], np.maximum(top[:, 0], x) + 25, low]
    got = players.positions({"kp": kp, "box": box, "size": np.array([1280, 720])}, CAL)
    assert cut.sum() > 30 and np.abs(got[cut] - np.c_[np.full(n, 3.), y][cut]).max() < .3


def test_people_at_the_mesh_are_not_players():
    rng = np.random.default_rng(0); still = rng.normal(0, .05, (300, 2))
    assert players.bystander(still + [-.2, 9], 10)
    assert not players.bystander(still + [5, 9], 10)                         # standing still on the court
    assert not players.bystander(still + [.2, 9], 1)                         # only for a moment
    assert not players.bystander(np.c_[np.full(300, .2), np.linspace(3, 9, 300)], 10)
