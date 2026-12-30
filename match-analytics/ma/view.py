"""Where the camera hangs and what it can see, worked out from the court calibration alone.

    python -m ma.view calibrations/court.json

Run it right after mounting a camera: it says which part of the court is out of the picture and whether tilting helps.
Assumes the picture is not cropped (the middle of the lens is the middle of the picture).
"""
from __future__ import annotations

import argparse

import numpy as np

from .court import COURT_L, COURT_W, NET_Y, Calibration

BODY = 1.75               # m, an ordinary player


class Camera:
    """Court metres with height (x, y, z) <-> pixels."""

    def __init__(self, cal: Calibration):
        self.w, self.h = cal.image_size
        c = np.array([[1, 0, -self.w / 2], [0, 1, -self.h / 2], [0, 0, 1.]])
        G = c @ cal._H
        best = None
        for f in np.geomspace(.25, 4, 400) * self.w:                 # the two floor axes must be square and equally long
            M = np.diag([1 / f, 1 / f, 1]) @ G
            a, b = M[:, 0], M[:, 1]; na, nb = np.linalg.norm(a), np.linalg.norm(b)
            e = (a @ b / (na * nb)) ** 2 + np.log(na / nb) ** 2
            if best is None or e < best[0]:
                best = (e, f, M * 2 / (na + nb))
        self.error, self.f, M = best
        if M[2] @ [COURT_W / 2, NET_Y, 1] < 0:
            M = -M
        u, _, v = np.linalg.svd(np.c_[M[:, 0], M[:, 1], np.cross(M[:, 0], M[:, 1])])
        self.R, self.t = u @ v, M[:, 2]
        self.at = -self.R.T @ self.t                                 # where it hangs: x, y, height
        self.ok = bool(best[0] < .01 and .5 < self.at[2] < 30)

    def pixels(self, xyz, tilt: float = 0.) -> np.ndarray:
        """(N, 2); NaN behind the camera. tilt: degrees further down than it is now."""
        q = np.atleast_2d(np.asarray(xyz, float)) @ self.R.T + self.t
        a = np.radians(tilt); q = q @ np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]]).T
        z = np.where(q[:, 2:] > .05, q[:, 2:], np.nan)
        return q[:, :2] / z * self.f + [self.w / 2, self.h / 2]

    def floor(self, px, height) -> np.ndarray:
        """Court x, y of points seen at these pixels that are `height` metres above the floor."""
        px = np.atleast_2d(np.asarray(px, float))
        d = np.c_[(px - [self.w / 2, self.h / 2]) / self.f, np.ones(len(px))] @ self.R
        s = (np.asarray(height) - self.at[2]) / np.where(np.abs(d[:, 2]) < 1e-6, np.nan, d[:, 2])
        return np.where((s > 0)[:, None], self.at[:2] + d[:, :2] * s[:, None], np.nan)

    def far_half(self) -> tuple[int, int, int, int] | None:
        """The part of the picture with the far half in it (16:9), for a second, closer look. None if it already fills the picture."""
        p = self.pixels([(x, y, z) for x in (0, COURT_W) for y in (NET_Y - 1, COURT_L) for z in (0, 3.)])
        if not self.ok or not np.isfinite(p).all():
            return None
        (x0, y0), (x1, y1) = p.min(0), p.max(0)
        w = max(x1 - x0, (y1 - y0) * 16 / 9) * 1.04; h = w * 9 / 16
        if w > .5 * self.w or h > self.h:                                  # already close enough
            return None
        x = np.clip((x0 + x1 - w) / 2, 0, self.w - w); y = np.clip(y1 - h * .98, 0, self.h - h)
        return int(x), int(y), int(x + w), int(y + h)

    def lost(self, height: float, tilt: float = 0.) -> float:
        """How many metres from the near glass a point at this height is still below the picture (centre of the court)."""
        y = np.arange(0, NET_Y, .05)
        p = self.pixels(np.c_[np.full(len(y), COURT_W / 2), y, np.full(len(y), height)], tilt)[:, 1]
        seen = np.flatnonzero(p < self.h)
        return float(y[seen[0]]) if len(seen) else NET_Y

    def best_tilt(self) -> int:
        """Degrees further down that show the most floor while far players and balls 3 m up at the far glass stay in."""
        t = [a for a in range(0, 31) if self.pixels([[COURT_W / 2, COURT_L, 3.]], a)[0, 1] > 0]
        return max(t, default=0)


def report(cal: Calibration) -> str:
    c = Camera(cal)
    if not c.ok:
        return "The camera position cannot be worked out from these points. Click more points, or use the uncropped picture."
    tall = lambda y: np.linalg.norm(np.diff(c.pixels([[5, y, 0], [5, y, BODY]]), axis=0)) / c.h
    t = c.best_tilt()
    out = [f"Camera: {c.at[2]:.1f} m high, {abs(c.at[1]):.1f} m {'behind' if c.at[1] < 0 else 'in front of'} the near glass, {2 * np.degrees(np.arctan(c.w / 2 / c.f)):.0f} degrees wide",
           f"Near side: feet are out of the picture in the last {c.lost(0):.1f} m, the whole body in the last {c.lost(BODY):.1f} m",
           f"Far player: {100 * tall(17):.0f}% of the picture height ({tall(17) * 1080:.0f} pixels at 1080p, {tall(17) * 2160:.0f} at 4K)"]
    if t >= 3 and c.lost(0) > .5:
        out.append(f"Tilting it {t} degrees further down would cut that to {c.lost(0, t):.1f} m for the feet and {c.lost(BODY, t):.1f} m for the body")
    return "\n".join(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("calibration")
    print(report(Calibration.load(ap.parse_args().calibration)))
