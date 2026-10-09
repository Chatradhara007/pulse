/** Rating over time — one point per event day (the honest granularity: the
 *  engine fits all matches at once, so a rating belongs to a date, not to a
 *  single match). Plain SVG, no chart library. */
export function RatingChart({ points }: { points: { day: string; rating: number }[] }) {
  if (points.length < 2) {
    return <p className="text-sm text-ink-2">The chart appears after a second rated event.</p>;
  }
  const W = 600, H = 180, P = { l: 34, r: 12, t: 12, b: 26 };
  const ys = points.map((p) => p.rating);
  let lo = Math.floor(Math.min(...ys) - 0.3), hi = Math.ceil(Math.max(...ys) + 0.3);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  lo = Math.max(1, lo); hi = Math.min(10, hi);
  const t0 = Date.parse(points[0]!.day), t1 = Date.parse(points[points.length - 1]!.day);
  const x = (d: string) => P.l + ((Date.parse(d) - t0) / Math.max(t1 - t0, 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.rating).toFixed(1)}`).join(" ");
  const ticks = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((v, _, a) => a.length <= 6 || v % 2 === 0);
  const last = points[points.length - 1]!;
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img"
      aria-label={`Rating over time, from ${points[0]!.rating.toFixed(2)} to ${last.rating.toFixed(2)}`}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
          <text x={P.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">{v}</text>
        </g>
      ))}
      <text x={P.l} y={H - 6} fontSize="11" fill="var(--ink-3)">{fmt(points[0]!.day)}</text>
      <text x={W - P.r} y={H - 6} fontSize="11" fill="var(--ink-3)" textAnchor="end">{fmt(last.day)}</text>
      <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p) => <circle key={p.day} cx={x(p.day)} cy={y(p.rating)} r="3" fill="var(--brand)" />)}
      <circle cx={x(last.day)} cy={y(last.rating)} r="5.5" fill="var(--ball)" stroke="var(--brand)" strokeWidth="2" />
    </svg>
  );
}
