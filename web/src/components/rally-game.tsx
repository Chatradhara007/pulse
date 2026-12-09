"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CourtGraphic } from "@/components/ui";

const W = 320;
const H = 480;
const BALL_R = 8;
const PADDLE_W = 76;
const PADDLE_H = 10;
const PADDLE_Y = H - 34;
const BEST_KEY = "pulse-rally-best";

/**
 * The hero court. Poke the ball on it and a tiny rally game opens: keep the ball in play.
 * Purely for fun, nothing is saved but your best streak on this device.
 */
export function RallyHero({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Psst… hit the ball" aria-label="Play a quick rally"
        className={`${className ?? ""} group cursor-pointer`}>
        <CourtGraphic className="h-full w-full" />
        <span className="absolute left-[62%] top-[30%] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand transition-transform duration-300 group-hover:-translate-y-4 group-hover:scale-125" />
      </button>
      {open && <RallyDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function readBest(): number {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}
function saveBest(n: number) {
  try { localStorage.setItem(BEST_KEY, String(n)); } catch { /* private mode: fine */ }
}

type Phase = "ready" | "playing" | "over";

function RallyDialog({ onClose }: { onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const phase = useRef<Phase>("ready");
  const paddleX = useRef(W / 2);
  const ball = useRef({ x: W / 2, y: PADDLE_Y - 40, vx: 0, vy: 0 });
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(readBest);
  const [shown, setShown] = useState<Phase>("ready");
  const scoreRef = useRef(0);

  const serve = useCallback(() => {
    scoreRef.current = 0;
    setScore(0);
    ball.current = { x: W / 2, y: 90, vx: (Math.random() < 0.5 ? -1 : 1) * 120, vy: 230 };
    phase.current = "playing";
    setShown("playing");
  }, []);

  // Esc closes; the page behind stays put while the game is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = W * dpr;
    el.height = H * dpr;
    ctx.scale(dpr, dpr);

    const css = getComputedStyle(document.documentElement);
    const col = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const brand = col("--brand", "#4d6b00");
    const ink = col("--ink", "#111");
    const line = col("--line", "#ddd");
    const surface = col("--surface", "#fff");

    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.04);
      last = now;
      const b = ball.current;

      if (phase.current === "playing") {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        // side glass
        if (b.x < BALL_R) { b.x = BALL_R; b.vx = Math.abs(b.vx); }
        if (b.x > W - BALL_R) { b.x = W - BALL_R; b.vx = -Math.abs(b.vx); }
        // back wall
        if (b.y < BALL_R) { b.y = BALL_R; b.vy = Math.abs(b.vy); }
        // your paddle
        const px = paddleX.current;
        if (b.vy > 0 && b.y + BALL_R >= PADDLE_Y && b.y - BALL_R <= PADDLE_Y + PADDLE_H
          && b.x >= px - PADDLE_W / 2 - BALL_R && b.x <= px + PADDLE_W / 2 + BALL_R) {
          const off = (b.x - px) / (PADDLE_W / 2); // -1 .. 1: where on the paddle it landed
          const speed = Math.min(Math.hypot(b.vx, b.vy) * 1.04, 560);
          const angle = off * 1.0; // radians from straight up
          b.vx = Math.sin(angle) * speed;
          b.vy = -Math.cos(angle) * speed;
          b.y = PADDLE_Y - BALL_R;
          scoreRef.current += 1;
          setScore(scoreRef.current);
        }
        // missed it
        if (b.y > H + BALL_R * 2) {
          phase.current = "over";
          setShown("over");
          if (scoreRef.current > readBest()) { saveBest(scoreRef.current); setBest(scoreRef.current); }
        }
      }

      // draw
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = surface;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = line;
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, W - 2, H - 2);
      ctx.beginPath(); ctx.moveTo(0, H * 0.28); ctx.lineTo(W, H * 0.28); ctx.moveTo(W / 2, H * 0.28); ctx.lineTo(W / 2, H); ctx.stroke();
      ctx.fillStyle = brand;
      ctx.beginPath(); ctx.roundRect(paddleX.current - PADDLE_W / 2, PADDLE_Y, PADDLE_W, PADDLE_H, 5); ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.fill();

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const move = (clientX: number) => {
    const el = canvas.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W;
    paddleX.current = Math.max(PADDLE_W / 2, Math.min(W - PADDLE_W / 2, x));
    if (phase.current === "ready") ball.current.x = paddleX.current;
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Rally mini game"
      className="fade fixed inset-0 z-[100] flex items-center justify-center bg-ink/60 p-4 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pop w-full max-w-[340px] select-none rounded-3xl border border-line bg-bg p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">Rally</p>
            <p className="score text-3xl font-bold leading-none">{score}</p>
          </div>
          <p className="text-sm text-ink-3">Best <span className="score font-bold text-ink">{best}</span></p>
          <button type="button" onClick={onClose} aria-label="Close game"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink-2 hover:text-ink">✕</button>
        </div>
        <div className="relative overflow-hidden rounded-2xl border border-line">
          <canvas ref={canvas} style={{ width: "100%", aspectRatio: `${W} / ${H}`, touchAction: "none", display: "block" }}
            onPointerMove={(e) => move(e.clientX)}
            onPointerDown={(e) => { move(e.clientX); if (phase.current !== "playing") serve(); }} />
          {shown !== "playing" && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-surface/70 text-center">
              <p className="text-xl font-bold">{shown === "over" ? `${score} in a row` : "Keep the rally going"}</p>
              <p className="text-sm text-ink-2">{shown === "over" ? "Tap to go again" : "Move to steer · tap to serve"}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
