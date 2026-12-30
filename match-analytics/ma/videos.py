"""Two videos per player: best plays (vertical, follows the player) and mistakes (freeze, drawing, tip).

Everything written on screen comes from analyse.py. Nothing is claimed that was not measured.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .analyse import RULES
from .court import COURT_L, COURT_W, NET_Y

LIME, RED, WHITE = (212, 255, 63), (255, 84, 72), (255, 255, 255)
SAY = {     # kind: title, what happened, what to do instead
    "net_error": ("Ball not getting over the net", "{times} of your {of} shots ended the rally without crossing the net.",
                  "Under pressure, lift the ball: aim a metre over the net, or play a lob and reset."),
    "out_error": ("Shots that missed", "{times} of your {of} shots cleared the net but lost the point.",
                  "Leave more margin: aim for the middle of the court and let the ball bounce before the glass."),
    "middle_court": ("Caught in the middle", "At {times} of the opponents' {of} shots you were standing between the net and the back.",
                     "The middle is the hardest place to defend. Move all the way to the net, or stay back near the glass."),
    "split_pair": ("One up, one back", "{times} times you were well behind your partner while the ball was in play.",
                   "Move as a pair. When your partner goes to the net, go too. When one drops back, both drop back."),
    "open_middle": ("Gap in the middle", "{times} times you and your partner were more than {gap:.0f} m apart side by side.",
                    "Close the middle first. Most balls go there, so keep about 4 to 5 m between you and shift together."),
}


def font(size: int, bold: bool = True):
    for f in (("segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf") if bold else ("segoeui.ttf", "arial.ttf", "DejaVuSans.ttf")):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def wrap(text: str, f, width: int) -> list[str]:
    out = [""]
    for w in text.split():
        t = (out[-1] + " " + w).strip()
        if f.getlength(t) <= width or not out[-1]:
            out[-1] = t
        else:
            out.append(w)
    return out


def panel(im: np.ndarray, title: str, body: str = "", colour=LIME, top: bool = False) -> np.ndarray:
    """A dark band with a title and wrapped text."""
    H, W = im.shape[:2]
    s = min(W, H) / 720
    ft, fb, pad = font(int(38 * s)), font(int(27 * s), False), int(26 * s)
    lt, lb = wrap(title, ft, W - 2 * pad), wrap(body, fb, W - 2 * pad) if body else []
    h = int(pad * 1.6 + len(lt) * 46 * s + len(lb) * 36 * s)
    y = 0 if top else H - h
    im[y:y + h] = (im[y:y + h] * .22).astype(np.uint8)
    p = Image.fromarray(im); d = ImageDraw.Draw(p); yy = y + int(pad * .7)
    for t in lt:
        d.text((pad, yy), t, font=ft, fill=colour); yy += int(46 * s)
    for t in lb:
        d.text((pad, yy), t, font=fb, fill=WHITE); yy += int(36 * s)
    return np.array(p)


class Out:
    def __init__(self, path: Path, w: int, h: int, fps: float):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{fps:.3f}", "-i", "-",
                                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path)], stdin=subprocess.PIPE)

    def put(self, im: np.ndarray, times: int = 1):
        for _ in range(times):
            self.p.stdin.write(im.tobytes())

    def close(self):
        self.p.stdin.close()
        if self.p.wait():
            raise RuntimeError("ffmpeg could not write the video")


class Maker:
    def __init__(self, video: str, d: dict, P: np.ndarray, cal):
        self.cap, self.d, self.P = cv2.VideoCapture(str(video)), d, P
        self.fps, self.vfps = float(d["fps"]), self.cap.get(5)
        self.W, self.H = map(int, d["size"])
        self.cal = cal.scaled(self.W, self.H)

    def frames(self, a: int, b: int):
        t = self.d["t"]
        i = round(t[a] * self.vfps); self.cap.set(1, i)
        for n in range(a, min(b, len(t))):
            want = round(t[n] * self.vfps)
            while i <= want:
                ok, im = self.cap.read(); i += 1
                if not ok:
                    return
            yield n, im[:, :, ::-1].copy()

    def px(self, xy) -> np.ndarray:
        return self.cal.to_pixels(np.asarray(xy, float))

    def ring(self, im, k: int, n: int, colour=LIME, label: str | None = None):
        p = self.P[k, n]
        if not np.isfinite(p).all():
            return
        a = np.linspace(0, 2 * np.pi, 40)
        pts = self.px(p + .55 * np.c_[np.cos(a), np.sin(a)]).astype(np.int32)
        cv2.polylines(im, [pts], True, (0, 0, 0), max(4, self.W // 280), cv2.LINE_AA); cv2.polylines(im, [pts], True, colour, max(2, self.W // 500), cv2.LINE_AA)
        if label:
            q = Image.fromarray(im); f = font(max(16, self.W // 70)); x, y = pts.mean(0)[0], pts[:, 1].max() + 4
            ImageDraw.Draw(q).text((x - f.getlength(label) / 2, y), label, font=f, fill=colour, stroke_width=2, stroke_fill=(0, 0, 0)); im[:] = np.array(q)

    # -- best plays ----------------------------------------------------------
    def best(self, k: int, e: dict, path: Path, seconds: float = 60, W: int = 720, H: int = 1280) -> int:
        clips, used = [], 0.
        for c in e["best"]:
            a = max(c["from"], c["to"] - int(14 * self.fps))         # the end of a long rally is the best part
            s = (c["to"] - a) / self.fps
            if used + s <= seconds or not clips:
                clips.append({**c, "from": a}); used += s
        if not clips:
            return 0
        out = Out(path, W, H, self.fps)
        z = min(self.W, int(self.H * W / H * 1.25))                   # wider than 9:16 so opponents and ball stay in view
        for i, c in enumerate(sorted(clips, key=lambda c: c["from"])):
            p = self.P[k, c["from"]:c["to"]].copy()
            ok = np.isfinite(p[:, 0])
            if not ok.any():
                continue
            cx = self.px(np.where(ok[:, None], p, np.nanmedian(p, 0)))[:, 0]
            n = int(self.fps * 1.6) | 1
            cx = np.clip(np.convolve(np.pad(cx, n // 2, mode="edge"), np.ones(n) / n, "valid"), z / 2, self.W - z / 2)
            head = ["Winning shot" if c["finish"] else "Point won" if c.get("won") else "Long rally" if c["hits"] >= 12 else "Good rally", f"{c['hits']} shots in the rally, {c['mine']} by {e['name']}"]
            for j, (f, im) in enumerate(self.frames(c["from"], c["to"])):
                self.ring(im, k, f)
                x = int(cx[min(j, len(cx) - 1)] - z / 2)
                cut = im[:, x:x + z]
                fg = cv2.resize(cut, (W, int(self.H * W / z)), interpolation=cv2.INTER_AREA)
                bg = cv2.GaussianBlur(cv2.resize(cut[:, z // 4:-(z // 4)], (W // 8, H // 8)), (0, 0), 5)
                fr = (cv2.resize(bg, (W, H)) * .45).astype(np.uint8)
                y = (H - fg.shape[0]) // 2; fr[max(0, y):max(0, y) + fg.shape[0]] = fg[:H]
                fr = panel(fr, e["name"], f"Best plays {i + 1} of {len(clips)}", top=True)
                out.put(panel(fr, *head))
        out.close()
        return len(clips)

    # -- mistakes ------------------------------------------------------------
    def draw(self, im: np.ndarray, k: int, n: int, kind: str):
        me, mate = self.P[k, n], self.P[k ^ 1, n]
        far = me[1] > NET_Y
        if kind == "middle_court":
            Z = RULES["zones"]
            y = [NET_Y + s for s in (Z["net_m"], Z["back_m"])] if far else [NET_Y - s for s in (Z["net_m"], Z["back_m"])]
            poly = self.px([[0, y[0]], [COURT_W, y[0]], [COURT_W, y[1]], [0, y[1]]]).astype(np.int32)
            o = im.copy(); cv2.fillPoly(o, [poly], RED); im[:] = cv2.addWeighted(o, .35, im, .65, 0)
        if kind in ("split_pair", "open_middle") and np.isfinite(mate).all():
            a, b = self.px([me, mate]).astype(int)
            cv2.arrowedLine(im, tuple(a), tuple(b), RED, 4, cv2.LINE_AA, tipLength=.04); cv2.arrowedLine(im, tuple(b), tuple(a), RED, 4, cv2.LINE_AA, tipLength=.04)
            q = Image.fromarray(im); t = f"{np.hypot(*(me - mate)):.1f} m"
            ImageDraw.Draw(q).text(tuple((a + b) // 2 - [40, 50]), t, font=font(max(26, self.W // 45)), fill=WHITE, stroke_width=4, stroke_fill=(0, 0, 0)); im[:] = np.array(q)
        self.ring(im, k, n, RED, "you")

    def mistakes(self, k: int, e: dict, path: Path, top: int = 3, examples: int = 2, W: int = 1280, H: int = 720) -> int:
        if not e["mistakes"]:
            return 0
        out, fit = Out(path, W, H, self.fps), lambda im: cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA)
        def fit(im):
            s = min(W / self.W, H / self.H); q = cv2.resize(im, (int(self.W * s), int(self.H * s)), interpolation=cv2.INTER_AREA)
            c = np.zeros((H, W, 3), np.uint8); y, x = (H - q.shape[0]) // 2, (W - q.shape[1]) // 2; c[y:y + q.shape[0], x:x + q.shape[1]] = q
            return c
        for i, m in enumerate(e["mistakes"][:top]):
            title, what, tip = SAY[m["kind"]]
            what = what.format(times=m["times"], of=m["of"], gap=RULES["pair"]["middle_gap_m"])
            ok = [n for n in m["frames"] if np.isfinite(self.P[k, n]).all()]
            pick = [ok[j] for j in np.linspace(0, len(ok) - 1, min(examples, len(ok))).astype(int)] if ok else []
            hold = None
            for j, n in enumerate(pick):
                lead = int(2.2 * self.fps)
                for f, im in self.frames(max(0, n - lead), n + int(1.2 * self.fps)):
                    if f == n:
                        z = im.copy(); self.draw(z, k, n, m["kind"]); hold = fit(z)
                        out.put(panel(hold.copy(), f"{i + 1}. {title}", what, RED), int(3.2 * self.fps))
                    self.ring(im, k, f)
                    out.put(panel(fit(im), f"{i + 1}. {title}", f"Example {j + 1} of {len(pick)}", top=True))
            if hold is not None:
                out.put(panel((hold * .5).astype(np.uint8), "What to do instead", tip), int(4 * self.fps))
        out.close()
        return min(top, len(e["mistakes"]))
