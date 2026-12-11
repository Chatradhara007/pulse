"""Run the ball model on any padel video (no labels) and draw what it sees."""
import argparse, csv, json, math, sys, time
from collections import deque
from pathlib import Path
import cv2, numpy as np, torch
sys.path.insert(0, str(Path(__file__).resolve().parent))
from model import BallNet, peak

def letterbox(frame, W, H):
    h, w = frame.shape[:2]; s = min(W / w, H / h)
    nw, nh = int(round(w * s)), int(round(h * s))
    img = cv2.resize(frame, (nw, nh), interpolation=cv2.INTER_AREA)
    px, py = (W - nw) // 2, (H - nh) // 2
    out = np.zeros((H, W, 3), np.uint8); out[py:py + nh, px:px + nw] = img
    return out, s, px, py

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True); ap.add_argument("--checkpoint", required=True)
    ap.add_argument("--out", required=True); ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--seconds", type=float, default=120.0); ap.add_argument("--thr", type=float, default=0.5)
    ap.add_argument("--trail", type=float, default=0.5)
    a = ap.parse_args()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ck = torch.load(a.checkpoint, map_location=device); W, H = ck["size"]
    model = BallNet(width=ck.get("width", 32)).to(device).eval(); model.load_state_dict(ck["model"])
    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened(): sys.exit(f"Can't open {a.video}")
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    vw, vh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    step = max(1, round(vfps / 30.0)); first = int(a.start * vfps)
    last = first + int(a.seconds * vfps) if a.seconds else 10 ** 12
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    writer = cv2.VideoWriter(str(out / "overlay.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), vfps / step, (vw, vh))
    print(f"Device {device} · {vw}x{vh} at {vfps:.1f} fps · every {step} frame(s) · from {a.start:.0f}s", flush=True)
    buf = deque(maxlen=3); trail = deque(maxlen=max(2, int(a.trail * vfps / step)))
    rows, idx, t0 = [], first, time.time(); seen_n = jumps = steps_seen = 0; prev = None
    while idx <= last:
        ok, frame = cap.read()
        if not ok: break
        if (idx - first) % step: idx += 1; continue
        img, s, px, py = letterbox(frame, W, H); buf.append(img)
        seen, u, v, sc = False, None, None, 0.0
        if len(buf) == 3:
            x = torch.from_numpy(np.stack(buf).astype(np.float32) / 255.0).permute(0, 3, 1, 2).reshape(1, 9, H, W).to(device)
            with torch.no_grad(), torch.autocast(device_type=device.type, enabled=device.type == "cuda"):
                heat = torch.sigmoid(model(x).float())[0, 0].cpu()
            mx, my, sc = peak(heat); u, v = (mx - px) / s, (my - py) / s
            seen = sc >= a.thr and 0 <= u < vw and 0 <= v < vh
        if seen:
            seen_n += 1
            if prev is not None:
                steps_seen += 1; jumps += math.hypot(u - prev[0], v - prev[1]) > 0.08 * vw
            prev = (u, v); trail.append((int(u), int(v)))
        else:
            prev = None; trail.append(None)
        pts = [p for p in trail if p]
        for k in range(1, len(pts)): cv2.line(frame, pts[k - 1], pts[k], (0, 200, 255), 2)
        if seen:
            cv2.circle(frame, (int(u), int(v)), 9, (0, 230, 255), -1); cv2.circle(frame, (int(u), int(v)), 16, (0, 230, 255), 2)
        cv2.putText(frame, f"{idx / vfps:7.2f}s  ball score {sc:.2f}", (30, vh - 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2)
        writer.write(frame)
        rows.append({"frame": idx, "t": round(idx / vfps, 3), "seen": seen, "conf": round(sc, 3),
                     "x": round(u, 1) if seen else "", "y": round(v, 1) if seen else ""})
        if len(rows) % 600 == 0: print(f"{len(rows)} frames · {len(rows) / (time.time() - t0):.0f} frames/s", flush=True)
        idx += 1
    cap.release(); writer.release(); n = len(rows)
    summary = {"video": a.video, "frames": n, "seconds_of_video": round(n * step / vfps, 1),
               "ball_seen_pct": round(100 * seen_n / n, 1) if n else None,
               "jumpy_steps_pct": round(100 * jumps / steps_seen, 1) if steps_seen else None}
    (out / "summary.json").write_text(json.dumps(summary, indent=2))
    with (out / "ball.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["frame", "t", "seen", "conf", "x", "y"]); w.writeheader(); w.writerows(rows)
    print(json.dumps(summary, indent=2)); print(f"Watch {out / 'overlay.mp4'}")

if __name__ == "__main__":
    main()
