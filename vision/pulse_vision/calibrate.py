"""Click-to-calibrate a fixed court camera (run once per camera position).

    python -m pulse_vision.calibrate match.mp4 --out court1.json [--at 30] [--preset deccan]

A window shows one frame. It asks for each court point in turn:
    left-click  = place the point
    s           = skip it (not visible)
    u           = undo the last point
    Enter       = finish (needs 4 or more points)
    q / Esc     = quit without saving
Then it draws the court lines over the frame so you can see if they sit on the
real lines, and saves the calibration (pixels, homography, error).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2

from .court import DECCAN_BROADCAST_IGNORE_1343x760, LANDMARKS, Calibration
from .settings import code_version, config

ORDER = ["near_T", "far_T", "net_left", "net_right", "net_centre", "far_service_left", "far_service_right",
         "near_service_left", "near_service_right", "far_corner_left", "far_corner_right",
         "near_corner_left", "near_corner_right"]

HELP = {
    "near_T": "centre line meets the NEAR service line",
    "far_T": "centre line meets the FAR service line",
    "net_left": "bottom of the net at the LEFT wall",
    "net_right": "bottom of the net at the RIGHT wall",
    "net_centre": "bottom of the net at the centre line",
    "far_service_left": "FAR service line meets the LEFT wall",
    "far_service_right": "FAR service line meets the RIGHT wall",
    "near_service_left": "NEAR service line meets the LEFT wall",
    "near_service_right": "NEAR service line meets the RIGHT wall",
    "far_corner_left": "floor corner: FAR back wall + LEFT wall",
    "far_corner_right": "floor corner: FAR back wall + RIGHT wall",
    "near_corner_left": "floor corner: NEAR back wall + LEFT wall",
    "near_corner_right": "floor corner: NEAR back wall + RIGHT wall",
}


def grab_frame(video: str, at_seconds: float):
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        sys.exit(f"Can't open {video}")
    cap.set(cv2.CAP_PROP_POS_MSEC, at_seconds * 1000)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        sys.exit("Couldn't read a frame at that time; try a smaller --at")
    return frame


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", help="video file (or an image of one frame)")
    ap.add_argument("--out", required=True, help="where to save the calibration JSON")
    ap.add_argument("--at", type=float, default=10.0, help="seconds into the video to take the frame from")
    ap.add_argument("--preset", choices=["deccan"], help="ignore the Deccan broadcast scoreboard and logos")
    ap.add_argument("--court-id", help="PULSE court id: also writes <out>_pulse.json to paste on the host's court page")
    a = ap.parse_args(argv)

    frame = cv2.imread(a.video) if a.video.lower().endswith((".png", ".jpg", ".jpeg")) else grab_frame(a.video, a.at)
    h, w = frame.shape[:2]
    pts: dict[str, tuple[float, float]] = {}
    idx = 0
    win = "PULSE calibration"

    def on_click(event, x, y, *_):
        nonlocal idx
        if event == cv2.EVENT_LBUTTONDOWN and idx < len(ORDER):
            pts[ORDER[idx]] = (float(x), float(y))
            idx += 1

    cv2.namedWindow(win, cv2.WINDOW_NORMAL)
    cv2.setMouseCallback(win, on_click)
    while True:
        view = frame.copy()
        for n, (x, y) in pts.items():
            cv2.circle(view, (int(x), int(y)), 6, (0, 255, 255), 2)
            cv2.putText(view, n, (int(x) + 8, int(y) - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1)
        msg = f"Click: {HELP[ORDER[idx]]}   (s=skip, u=undo, Enter=done)" if idx < len(ORDER) else "All points done. Enter = save"
        cv2.rectangle(view, (0, h - 34), (w, h), (0, 0, 0), -1)
        cv2.putText(view, msg, (10, h - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1)
        cv2.imshow(win, view)
        k = cv2.waitKey(30) & 0xFF
        if k in (ord("q"), 27):
            sys.exit("Quit without saving")
        if k == ord("s") and idx < len(ORDER):
            idx += 1
        if k == ord("u") and idx > 0:
            idx -= 1
            pts.pop(ORDER[idx], None)
        if k in (13, 10):
            if len(pts) >= 4:
                break
            print("Need at least 4 points")

    ignore = []
    if a.preset == "deccan":
        sx, sy = w / 1343, h / 760
        ignore = [(int(x1 * sx), int(y1 * sy), int(x2 * sx), int(y2 * sy)) for x1, y1, x2, y2 in DECCAN_BROADCAST_IGNORE_1343x760]
    cal = Calibration((w, h), pts, ignore).fit()
    cal.save(a.out)
    if a.court_id:
        contract = Path(a.out).with_name(Path(a.out).stem + "_pulse.json")
        contract.write_text(json.dumps(cal.to_contract(a.court_id, code_version(), config()["version"]), indent=1))
        print(f"Saved {contract} (error on the floor: {cal.reproj_error_m():.2f} m)")
    check = a.out.rsplit(".", 1)[0] + "_check.png"
    cv2.imwrite(check, cal.draw(frame))
    print(f"Saved {a.out}. Mean error {cal.error_px:.1f} px (under ~8 px is good). Check the overlay: {check}")
    worst = max(cal.point_errors, key=cal.point_errors.get)
    if cal.point_errors[worst] > 15:
        print(f"  '{worst}' is {cal.point_errors[worst]:.0f} px off: probably a wrong click. Run again and skip or re-click it.")
    cv2.imshow(win, cal.draw(frame))
    cv2.waitKey(0)


if __name__ == "__main__":
    main()

assert set(ORDER) == set(LANDMARKS)
