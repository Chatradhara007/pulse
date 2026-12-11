"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Launch intro, at most 1.4 s, on every full page load and reload (the root layout
 * stays mounted on in-app navigation, so it never replays there).
 *
 *   0.00  the ball sits centre stage; it draws in while its glow builds (anticipation)
 *   0.22  release: a lime-to-shadow-lime wash blooms out like watercolour, in three
 *         staggered blooms with wet, uneven edges (a pre-rendered texture)
 *   0.92  the wash dissolves, the page is underneath, and the ball winds up and flies
 *         (FLIP) into the header logo; at 1.40 the overlay leaves the DOM
 *
 * The overlay is server-rendered, so the page never flashes first. The clock starts
 * when the HTML arrived (navigation responseStart), not at hydration: on a slow phone
 * the effect joins the timeline wherever it already is, so the total never grows.
 * No JS: CSS fades the overlay out after 2.8 s. Reduced motion: CSS does a 200 ms fade.
 */

const TOTAL = 1400;
const OUT_BACK = "cubic-bezier(0.34, 1.56, 0.64, 1)"; // overshoot and settle
const BLOOM = "cubic-bezier(0.25, 0.8, 0.25, 1)";   // paint: wets fast, then creeps
const BALL = 0.875; // the ball fills 448 of the PNG's 512 px

export function IntroLoader() {
  const ref = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const o = ref.current;
    if (!o) return;
    const q = <T extends Element>(s: string) => o.querySelector(s) as T;
    const ball = q<HTMLImageElement>(".intro-ball"), bg = q<HTMLElement>(".intro-bg"),
      glow = q<HTMLElement>(".intro-glow"),
      blobs = Array.from(o.querySelectorAll<HTMLElement>(".intro-paint"));

    const anims: Animation[] = [];
    const timers: number[] = [];
    let over = false;

    // Scroll lock without hiding the scrollbar (hiding it would shift the header logo).
    const block = (ev: Event) => ev.preventDefault();
    const keys = (ev: KeyboardEvent) => { if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(ev.key)) ev.preventDefault(); };
    addEventListener("wheel", block, { passive: false });
    addEventListener("touchmove", block, { passive: false });
    addEventListener("keydown", keys);
    const unlock = () => {
      removeEventListener("wheel", block);
      removeEventListener("touchmove", block);
      removeEventListener("keydown", keys);
      removeEventListener("resize", onResize);
    };
    const finish = () => { if (over) return; over = true; unlock(); setDone(true); };

    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const elapsed = performance.now() - (nav?.responseStart || 0);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // No Web Animations API (or it is blocked): get out of the way at once.
    if (reduced || elapsed >= TOTAL || typeof o.animate !== "function") {
      timers.push(window.setTimeout(finish, reduced ? 220 : 0));
      return () => { timers.forEach(clearTimeout); unlock(); };
    }

    /** Animate on the shared clock: `at` is ms from the start of the intro. */
    const go = (el: Element, k: Keyframe[], at: number, duration: number, easing = "linear") => {
      const a = el.animate(k, { delay: at - elapsed, duration, easing, fill: "forwards" });
      anims.push(a);
      return a;
    };
    const later = (at: number, fn: () => void) => timers.push(window.setTimeout(fn, Math.max(0, at - elapsed)));
    const img = ball.offsetWidth;

    // 0.00 - 0.22: the ball is already there; it draws in while its glow builds (anticipation).
    go(glow, [{ transform: "scale(1)", opacity: 0.5 }, { transform: "scale(1.7)", opacity: 1 }], 0, 220, "cubic-bezier(0.5, 0, 0.75, 0)");
    go(ball, [
      { transform: "scale(1)", easing: "cubic-bezier(0.5, 0, 0.75, 0)" },
      { transform: "scale(0.86, 0.84)", offset: 0.45, easing: OUT_BACK },
      { transform: "scale(1)" },
    ], 0, 480);
    go(glow, [{ transform: "scale(1.7)", opacity: 1 }, { transform: "scale(3)", opacity: 0 }], 220, 350, "ease-out");

    // 0.22 - 0.70: watercolour bloom, three blooms bleeding in one after another.
    const cover = (el: HTMLElement) => (Math.hypot(innerWidth, innerHeight) / 2 + 60) / (el.offsetWidth * 0.4);
    blobs.forEach((el, i) => {
      const end = cover(el) * [1, 0.9, 0.8][i];
      go(el, [
        { transform: `rotate(${i * 120}deg) scale(${(img * BALL) / (el.offsetWidth * 0.9)})` },
        { transform: `rotate(${i * 120 + 25}deg) scale(${end})` },
      ], 220 + i * 50, 480 - i * 40, BLOOM);
    });
    go(q(".intro-light"), [{ opacity: 0 }, { opacity: 1 }], 260, 320, "ease-out");
    go(q(".intro-vignette"), [{ opacity: 0 }, { opacity: 1 }], 300, 380, "ease-out");

    // 0.92 - 1.40: the wash dissolves; the ball winds up and lands in the header.
    go(bg, [{ opacity: 1 }, { opacity: 0 }], 960, 360, "cubic-bezier(0.4, 0, 0.2, 1)");
    let flight: Animation | null = null;
    const flightKeys = () => {
      const ob = o.getBoundingClientRect(), cx = ob.width / 2, cy = ob.height / 2; // exact: the ball sits at 50% / 50%
      const t = document.querySelector("[data-pulse-logo]")?.getBoundingClientRect() ?? { left: 16, top: 17, width: 30, height: 30 };
      const dx = t.left + t.width / 2 - cx, dy = t.top + t.height / 2 - cy;
      return [
        { transform: "translate(0px, 0px) scale(1)", easing: "cubic-bezier(0.3, 0, 0.5, 1)" },
        // anticipation: lean away from the target, slightly bigger
        { transform: `translate(${-dx * 0.04}px, ${-dy * 0.04}px) scale(1.06)`, offset: 0.18, easing: "cubic-bezier(0.55, 0, 0.1, 1)" },
        { transform: `translate(${dx}px, ${dy}px) scale(${t.width / img})` },
      ];
    };
    let resized = false;
    function onResize() {
      if (resized) return;
      resized = true;
      (flight?.effect as KeyframeEffect | null)?.setKeyframes(flightKeys());
    }
    addEventListener("resize", onResize);

    // Read the header logo once fonts and layout are ready.
    document.fonts.ready.then(() => {
      if (over) return;
      flight = go(ball, flightKeys(), 920, 480);
      flight.finished.then(finish, () => {});
    });
    later(TOTAL - 300, () => { o.style.pointerEvents = "none"; });
    later(TOTAL + 200, finish); // never later than this, even if fonts.ready hangs

    return () => { anims.forEach((a) => a.cancel()); timers.forEach(clearTimeout); unlock(); over = true; };
  }, []);

  if (done) return null;
  return (
    <div id="pulse-intro" ref={ref} className="intro" aria-hidden>
      <div className="intro-bg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="intro-paint" src="/intro-paint.webp" alt="" fetchPriority="high" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="intro-paint intro-paint--2" src="/intro-paint.webp" alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="intro-paint intro-paint--3" src="/intro-paint.webp" alt="" />
        <div className="intro-light" />
        <div className="intro-vignette" />
        <div className="intro-glow" />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="intro-ball" src="/pulse-ball.png" alt="" fetchPriority="high" />
    </div>
  );
}
