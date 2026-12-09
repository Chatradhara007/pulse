"""Train the ball model on prepared frames (prepare.py).

    python perception/ball/train.py --data ...\\pulse-data\\ball\\train_M --out ...\\pulse-data\\ball\\run1

Defaults fit an 8 GB GPU: 512x288 input, batch 8, mixed precision, 20 epochs
(about 1-2 hours). Lighting and colour changes, blur and mirror flips are added
on the fly so the model doesn't learn one arena's look (vulnerability V1).
Saves best.pt (best validation hit rate within 5 px) and last.pt.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset

sys.path.insert(0, str(Path(__file__).resolve().parent))
from model import BallNet, heatmap_loss, peak  # noqa: E402


class BallFrames(Dataset):
    def __init__(self, root: Path, samples: list, size: tuple[int, int], sigma: float, augment: bool):
        self.root, self.samples, (self.W, self.H) = root, samples, size
        self.sigma, self.augment = sigma, augment
        ys, xs = np.mgrid[0:self.H, 0:self.W]
        self.xs, self.ys = xs.astype(np.float32), ys.astype(np.float32)

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, i):
        t, x, y = self.samples[i]
        frames = [cv2.imread(str(self.root / "frames" / f"{f:06d}.jpg")) for f in (t - 2, t - 1, t)]
        img = np.stack(frames).astype(np.float32) / 255.0                  # (3, H, W, 3) BGR
        if self.augment:
            if random.random() < 0.5:                                        # mirror the court
                img = img[:, :, ::-1, :].copy(); x = self.W - 1 - x
            gain = np.array([random.uniform(0.9, 1.1) for _ in range(3)], np.float32)   # white balance
            img = img * random.uniform(0.7, 1.3) * gain                       # brightness
            mean = img.mean()
            img = (img - mean) * random.uniform(0.75, 1.25) + mean            # contrast
            if random.random() < 0.2:                                         # motion / focus blur
                k = random.choice([3, 5])
                img = np.stack([cv2.GaussianBlur(f, (k, k), 0) for f in img])
            if random.random() < 0.3:
                img = img + np.random.normal(0, 0.02, img.shape).astype(np.float32)
            img = np.clip(img, 0, 1)
        target = np.exp(-((self.xs - x) ** 2 + (self.ys - y) ** 2) / (2 * self.sigma ** 2)).astype(np.float32)
        x_in = torch.from_numpy(img).permute(0, 3, 1, 2).reshape(9, self.H, self.W)
        return x_in, torch.from_numpy(target)[None], torch.tensor([x, y], dtype=torch.float32)


def hit_rate(model, loader, device, px: float, thr: float) -> float:
    model.eval(); hits = n = 0
    with torch.no_grad():
        for x, _, xy in loader:
            with torch.autocast(device_type=device.type, enabled=device.type == "cuda"):
                heat = torch.sigmoid(model(x.to(device, non_blocking=True)).float())[:, 0].cpu()
            for h, (gx, gy) in zip(heat, xy.tolist()):
                px_, py_, s = peak(h)
                hits += int(s >= thr and math.hypot(px_ - gx, py_ - gy) <= px)
                n += 1
    model.train()
    return hits / max(1, n)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", required=True, help="folder written by prepare.py")
    ap.add_argument("--out", required=True)
    ap.add_argument("--epochs", type=int, default=20)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--width", type=int, default=32)
    ap.add_argument("--sigma", type=float, default=2.5, help="ball blob size in the heatmap, pixels at 512x288")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--val-share", type=float, default=0.1, help="last part of the match held out to watch training")
    ap.add_argument("--resume", default=None)
    a = ap.parse_args(argv)

    root = Path(a.data)
    idx = json.loads((root / "index.json").read_text())
    size = tuple(idx["size"])
    samples = sorted(idx["samples"])
    cut = int(len(samples) * (1 - a.val_share))          # contiguous hold-out, not random frames (V15)
    train_s, val_s = samples[:cut], samples[cut:]
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Device: {device} · train {len(train_s)} · val {len(val_s)} samples · {size[0]}x{size[1]}", flush=True)
    if device.type != "cuda":
        print("  Warning: no GPU found. Training will be very slow; check the PyTorch CUDA install.")

    dl = DataLoader(BallFrames(root, train_s, size, a.sigma, True), batch_size=a.batch, shuffle=True,
                    num_workers=a.workers, pin_memory=True, drop_last=True, persistent_workers=a.workers > 0)
    vl = DataLoader(BallFrames(root, val_s, size, a.sigma, False), batch_size=a.batch, shuffle=False,
                    num_workers=a.workers, pin_memory=True)
    model = BallNet(width=a.width).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=1e-4)
    scaler = torch.amp.GradScaler(enabled=device.type == "cuda")
    start, best = 0, -1.0
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    if a.resume:
        ck = torch.load(a.resume, map_location=device)
        model.load_state_dict(ck["model"]); opt.load_state_dict(ck["opt"]); start, best = ck["epoch"] + 1, ck.get("best", -1)
    if start >= a.epochs:
        sys.exit(f"Already trained {start} epochs; raise --epochs to continue.")
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=(a.epochs - start) * len(dl), pct_start=0.1)
    scale = size[0] / idx["orig"][0]                     # full-resolution pixels -> model pixels
    print(f"Model: {sum(p.numel() for p in model.parameters()) / 1e6:.1f} M parameters", flush=True)

    log = []
    for ep in range(start, a.epochs):
        t0, total = time.time(), 0.0
        for i, (x, y, _) in enumerate(dl):
            x, y = x.to(device, non_blocking=True), y.to(device, non_blocking=True)
            with torch.autocast(device_type=device.type, enabled=device.type == "cuda"):
                loss = heatmap_loss(model(x), y)
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss).backward(); scaler.step(opt); scaler.update()
            sched.step()
            total += loss.item()
            if i % 200 == 0:
                print(f"  epoch {ep + 1} · step {i}/{len(dl)} · loss {loss.item():.5f}", flush=True)
        v5 = hit_rate(model, vl, device, 5 * scale, 0.5)
        v10 = hit_rate(model, vl, device, 10 * scale, 0.5)
        row = {"epoch": ep + 1, "loss": round(total / len(dl), 6), "val_hit_5px": round(v5, 4), "val_hit_10px": round(v10, 4),
               "minutes": round((time.time() - t0) / 60, 1)}
        log.append(row); print(row, flush=True)
        ck = {"model": model.state_dict(), "opt": opt.state_dict(), "epoch": ep, "best": max(best, v5),
              "width": a.width, "size": size, "orig": idx["orig"]}
        torch.save(ck, out / "last.pt")
        if v5 > best:
            best = v5; torch.save(ck, out / "best.pt"); print(f"  new best: {v5:.3f} within 5 px (full-resolution pixels)")
        (out / "log.json").write_text(json.dumps(log, indent=2))
    print(f"Done. Best validation hit rate within 5 px: {best:.3f}. Checkpoint: {out / 'best.pt'}")


if __name__ == "__main__":
    main()
