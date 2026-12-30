"""Padel court geometry and camera calibration.

Court coordinates are metres, seen from above:
    x: 0 (left side wall) .. 10 (right side wall), from the camera's point of view
    y: 0 (back wall nearest the camera) .. 20 (far back wall); net at y = 10

A fixed camera is calibrated once: click a few known court points in one frame
and a homography maps every pixel on the court floor to metres. Players are
placed by the middle of the bottom of their box (their feet).
"""
from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np

COURT_W, COURT_L, NET_Y = 10.0, 20.0, 10.0
SERVICE = 6.95                     # service line distance from the net
NEAR_SERVICE_Y = NET_Y - SERVICE   # 3.05
FAR_SERVICE_Y = NET_Y + SERVICE    # 16.95

# Points you can click. Any 4 or more that are visible work; more = better.
LANDMARKS: dict[str, tuple[float, float]] = {
    "near_T": (5.0, NEAR_SERVICE_Y),            # centre line meets near service line
    "far_T": (5.0, FAR_SERVICE_Y),              # centre line meets far service line
    "net_left": (0.0, NET_Y),                   # net meets left wall, at the floor
    "net_right": (COURT_W, NET_Y),              # net meets right wall, at the floor
    "net_centre": (5.0, NET_Y),                 # centre line meets the net, at the floor
    "far_service_left": (0.0, FAR_SERVICE_Y),   # far service line meets left wall
    "far_service_right": (COURT_W, FAR_SERVICE_Y),
    "near_service_left": (0.0, NEAR_SERVICE_Y),
    "near_service_right": (COURT_W, NEAR_SERVICE_Y),
    "far_corner_left": (0.0, COURT_L),          # far back wall meets left wall, at the floor
    "far_corner_right": (COURT_W, COURT_L),
    "near_corner_left": (0.0, 0.0),
    "near_corner_right": (COURT_W, 0.0),
}

# Court lines (for drawing / checking a calibration by eye)
LINES = [
    ((0, 0), (COURT_W, 0)), ((0, COURT_L), (COURT_W, COURT_L)),
    ((0, 0), (0, COURT_L)), ((COURT_W, 0), (COURT_W, COURT_L)),
    ((0, NET_Y), (COURT_W, NET_Y)),
    ((0, NEAR_SERVICE_Y), (COURT_W, NEAR_SERVICE_Y)), ((0, FAR_SERVICE_Y), (COURT_W, FAR_SERVICE_Y)),
    ((5, NEAR_SERVICE_Y), (5, FAR_SERVICE_Y)),
]


@dataclass
class Calibration:
    """Pixel ↔ court mapping for one fixed camera, plus areas to ignore."""
    image_size: tuple[int, int]                       # (width, height) of the frames it was made on
    points: dict[str, tuple[float, float]]            # landmark name -> pixel (x, y)
    ignore: list[tuple[int, int, int, int]] = field(default_factory=list)  # overlay boxes (x1, y1, x2, y2)
    H: list[list[float]] | None = None                # court metres -> pixels
    error_px: float | None = None                     # mean reprojection error
    point_errors: dict[str, float] = field(default_factory=dict)

    def fit(self) -> "Calibration":
        names = [n for n in self.points if n in LANDMARKS]
        if len(names) < 4:
            raise ValueError(f"Need at least 4 known court points, got {len(names)}: {names}")
        court = np.float32([LANDMARKS[n] for n in names])
        px = np.float32([self.points[n] for n in names])
        H, _ = cv2.findHomography(court, px, 0)          # least squares over every clicked point
        if H is None:
            raise ValueError("These points don't define a court plane (are three of them on one line?)")
        self.H = H.tolist()
        back = cv2.perspectiveTransform(court.reshape(-1, 1, 2), H).reshape(-1, 2)
        errs = np.linalg.norm(back - px, axis=1)
        self.error_px = float(errs.mean())
        self.point_errors = {n: round(float(e), 1) for n, e in zip(names, errs)}   # a big one = a wrong click
        return self

    # -- mapping -------------------------------------------------------------
    @property
    def _H(self) -> np.ndarray:
        if self.H is None:
            self.fit()
        return np.asarray(self.H, dtype=np.float64)

    def to_court(self, px: np.ndarray) -> np.ndarray:
        """Pixels (N,2) -> court metres (N,2)."""
        px = np.asarray(px, dtype=np.float64).reshape(-1, 1, 2)
        if not len(px):
            return np.zeros((0, 2))
        return cv2.perspectiveTransform(px, np.linalg.inv(self._H)).reshape(-1, 2)

    def to_pixels(self, xy: np.ndarray) -> np.ndarray:
        xy = np.asarray(xy, dtype=np.float64).reshape(-1, 1, 2)
        return cv2.perspectiveTransform(xy, self._H).reshape(-1, 2)

    def scaled(self, width: int, height: int) -> "Calibration":
        """The same calibration for a video of a different resolution (same framing)."""
        sx, sy = width / self.image_size[0], height / self.image_size[1]
        c = Calibration((width, height), {k: (x * sx, y * sy) for k, (x, y) in self.points.items()},
                        [(int(a * sx), int(b * sy), int(c_ * sx), int(d * sy)) for a, b, c_, d in self.ignore])
        if c.points:
            return c.fit()
        c.H, c.error_px = (np.diag([sx, sy, 1.0]) @ self._H).tolist(), self.error_px     # from the database: no clicked points
        return c

    def ignored(self, x: float, y: float) -> bool:
        return any(x1 <= x <= x2 and y1 <= y <= y2 for x1, y1, x2, y2 in self.ignore)

    # -- files ---------------------------------------------------------------
    def save(self, path: str | Path) -> None:
        if self.H is None:
            self.fit()
        Path(path).write_text(json.dumps(asdict(self), indent=2))

    @staticmethod
    def load(path: str | Path) -> "Calibration":
        d = json.loads(Path(path).read_text())
        c = Calibration(tuple(d["image_size"]), {k: tuple(v) for k, v in d["points"].items()},
                        [tuple(b) for b in d.get("ignore", [])])
        return c.fit()

    # -- PULSE database (court_calibration.v1) --------------------------------
    def reproj_error_m(self) -> float:
        """Mean error of the clicked points on the court floor, in metres."""
        names = [n for n in self.points if n in LANDMARKS]
        back = self.to_court([self.points[n] for n in names])
        return float(np.linalg.norm(back - np.array([LANDMARKS[n] for n in names]), axis=1).mean())

    def to_contract(self, court_id: str, code_version: str, config_version: str) -> dict:
        return {
            "stamp": {"contract": "court_calibration.v1", "match_id": None, "code_version": code_version,
                      "model_version": None, "config_version": config_version,
                      "created_at": datetime.now(timezone.utc).isoformat()},
            "court_id": court_id, "segment_id": 0, "frame_range": [0, 0],
            "keypoints_px": [[float(x), float(y), 1.0] for x, y in list(self.points.values())[:12]],
            "H": np.linalg.inv(self._H).tolist(),            # the contract maps pixel -> metres
            "glass_px_lines": None, "reproj_error_m": round(self.reproj_error_m(), 4),
        }

    @staticmethod
    def from_contract(d: dict, width: int, height: int) -> "Calibration":
        """width/height: the video's size. The calibration must be made on a frame of the same size."""
        return Calibration((width, height), {}, H=np.linalg.inv(np.asarray(d["H"], dtype=float)).tolist(), error_px=0.0)

    # -- checking by eye -----------------------------------------------------
    def draw(self, frame: np.ndarray, color=(255, 0, 255)) -> np.ndarray:
        out = frame.copy()
        for a, b in LINES:
            for (x0, y0), (x1, y1) in [self._clip_segment(a, b)]:
                cv2.line(out, (int(x0), int(y0)), (int(x1), int(y1)), color, 2, cv2.LINE_AA)
        for name, (x, y) in self.points.items():
            cv2.circle(out, (int(x), int(y)), 6, (0, 255, 255), 2)
            cv2.putText(out, name, (int(x) + 8, int(y) - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 1, cv2.LINE_AA)
        for x1, y1, x2, y2 in self.ignore:
            cv2.rectangle(out, (x1, y1), (x2, y2), (0, 0, 255), 1)
        return out

    def _clip_segment(self, a, b, steps: int = 40):
        """Lines behind the camera blow up under a homography; draw only the part in front."""
        pts = np.linspace(a, b, steps)
        p = self.to_pixels(pts)
        w = (np.asarray(self.H) @ np.c_[pts, np.ones(len(pts))].T)[2]
        ok = w > 0
        p = p[ok]
        return (tuple(p[0]), tuple(p[-1])) if len(p) >= 2 else ((0, 0), (0, 0))


# Overlays on the Deccan Padel broadcast (1343x760 frame): scoreboard and logos.
DECCAN_BROADCAST_IGNORE_1343x760 = [
    (0, 0, 340, 125),        # scoreboard
    (1220, 0, 1343, 50),     # league logo
    (20, 630, 140, 720),     # left team logo
    (1210, 620, 1310, 735),  # right team logo
]
