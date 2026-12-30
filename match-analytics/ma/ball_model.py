"""TrackNet-style ball model: three stacked RGB frames in, one ball heatmap out.

A small U-Net. width=32 keeps it near 2.7 M parameters, which trains at batch 8
in mixed precision inside 8 GB of GPU memory at 512x288.
"""
from __future__ import annotations

import torch
from torch import nn


def block(cin: int, cout: int, n: int) -> nn.Sequential:
    layers = []
    for i in range(n):
        layers += [nn.Conv2d(cin if i == 0 else cout, cout, 3, padding=1, bias=False), nn.BatchNorm2d(cout), nn.ReLU(inplace=True)]
    return nn.Sequential(*layers)


class BallNet(nn.Module):
    def __init__(self, frames: int = 3, width: int = 32):
        super().__init__()
        w = width
        self.e1, self.e2, self.e3 = block(3 * frames, w, 2), block(w, 2 * w, 2), block(2 * w, 4 * w, 3)
        self.mid = block(4 * w, 8 * w, 3)
        self.d3, self.d2, self.d1 = block(8 * w + 4 * w, 4 * w, 3), block(4 * w + 2 * w, 2 * w, 2), block(2 * w + w, w, 2)
        self.head = nn.Conv2d(w, 1, 1)
        self.pool = nn.MaxPool2d(2)
        self.up = nn.Upsample(scale_factor=2, mode="nearest")

    def forward(self, x: torch.Tensor) -> torch.Tensor:          # x: (B, 9, H, W), H and W divisible by 8
        e1 = self.e1(x)
        e2 = self.e2(self.pool(e1))
        e3 = self.e3(self.pool(e2))
        m = self.mid(self.pool(e3))
        d3 = self.d3(torch.cat([self.up(m), e3], 1))
        d2 = self.d2(torch.cat([self.up(d3), e2], 1))
        d1 = self.d1(torch.cat([self.up(d2), e1], 1))
        return self.head(d1)                                      # logits (B, 1, H, W)


def heatmap_loss(logits: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    """TrackNetV2's weighted BCE: hard pixels (wrong and confident) count most."""
    p = torch.sigmoid(logits.float()).clamp(1e-6, 1 - 1e-6)
    y = target.float()
    loss = -((1 - p) ** 2 * y * torch.log(p) + p ** 2 * (1 - y) * torch.log(1 - p))
    return loss.mean()


def peak(heat: torch.Tensor, r: int = 2) -> tuple[float, float, float]:
    """(x, y, score) of the ball in one (H, W) probability map: the strongest pixel,
    refined to sub-pixel by a weighted average over its 5x5 neighbourhood (one
    model pixel is ~3.75 pixels of the 1920-wide video)."""
    h, w = heat.shape
    i = int(torch.argmax(heat))
    cx, cy, score = i % w, i // w, float(heat.view(-1)[i])
    x0, x1, y0, y1 = max(0, cx - r), min(w, cx + r + 1), max(0, cy - r), min(h, cy + r + 1)
    win = heat[y0:y1, x0:x1].float()
    tot = float(win.sum())
    if tot <= 0:
        return float(cx), float(cy), score
    ys = torch.arange(y0, y1, dtype=torch.float32)[:, None]
    xs = torch.arange(x0, x1, dtype=torch.float32)[None, :]
    return float((win * xs).sum()) / tot, float((win * ys).sum()) / tot, score
