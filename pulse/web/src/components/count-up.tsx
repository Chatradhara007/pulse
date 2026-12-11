"use client";

import { useEffect, useRef } from "react";

/**
 * A number that counts up to its value once, when it first appears.
 * The final value is in the HTML already, so nothing is missing without JavaScript.
 */
export function CountUp({ value, decimals = 2, ms = 800, className }: { value: number; decimals?: number; ms?: number; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let start = 0;
    const tick = (now: number) => {
      if (!start) start = now;
      const t = Math.min((now - start) / ms, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      node.textContent = (value * eased).toFixed(decimals);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); node.textContent = value.toFixed(decimals); };
  }, [value, decimals, ms]);
  return <span ref={el} className={className}>{value.toFixed(decimals)}</span>;
}
