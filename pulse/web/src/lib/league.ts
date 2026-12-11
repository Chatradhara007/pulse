/** League helpers shared by server pages and client components. */

export const RUBBER_LABEL: Record<string, string> = { MS: "Men's singles", WS: "Women's singles", MD: "Men's doubles", WD: "Women's doubles", XD: "Mixed doubles", DEC: "Game Breaker" };
export const RUBBER_SHORT: Record<string, string> = { MS: "MS", WS: "WS", MD: "MD", WD: "WD", XD: "XD", DEC: "GB" };
/** "Men's doubles 2" when a tie has the same kind twice (same as league_rubber_name) */
export function rubberName(rubbers: { no: number; kind: string }[], r: { no: number; kind: string }) {
  const same = rubbers.filter((x) => x.kind === r.kind);
  return RUBBER_LABEL[r.kind] + (r.kind !== "DEC" && same.length > 1 ? ` ${same.filter((x) => x.no <= r.no).length}` : "");
}
/** "Sun 18 Oct, 4:00 PM" in India time */
export function tieWhen(t: { starts_at?: string | null; scheduled_on: string | null }) {
  if (t.starts_at) return new Date(t.starts_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return t.scheduled_on ? new Date(t.scheduled_on).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) : "";
}
