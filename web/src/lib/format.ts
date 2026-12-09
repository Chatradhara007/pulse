import type { Database } from "@/lib/database.types";

export type Level = Database["public"]["Enums"]["level"];
export type Division = Database["public"]["Enums"]["division"];
export type TournamentStatus = Database["public"]["Enums"]["tournament_status"];

export const LEVEL_LABEL: Record<Level, string> = { beginner: "Beginner", medium: "Intermediate", pro: "Advanced" };
export const LEVEL_ORDER: Level[] = ["pro", "medium", "beginner"];
export const DIVISION_LABEL: Record<Division, string> = { MD: "Men's", WD: "Women's", XD: "Mixed", OD: "Open", MS: "Men's singles", WS: "Women's singles" };
/** Padel divisions (pickleball adds singles: MS, WS). */
export const DIVISIONS: Division[] = ["MD", "WD", "XD", "OD"];

/** Who may enter a division: men's and women's are single-gender, Mixed and Open take anyone. */
export const divisionAllows = (d: Division, gender: "M" | "F" | null | undefined) =>
  !gender || (d === "MD" || d === "MS" ? gender === "M" : d === "WD" || d === "WS" ? gender === "F" : true);

/** "Women only" / "Men only" when every category is for one gender, else null. */
export function genderOnly(divisions: Division[]): "Women only" | "Men only" | null {
  if (!divisions.length) return null;
  if (divisions.every((d) => d === "WD" || d === "WS")) return "Women only";
  if (divisions.every((d) => d === "MD" || d === "MS")) return "Men only";
  return null;
}

export const levelLabel = (l: Level | null | undefined) => (l ? LEVEL_LABEL[l] : "Unrated");
/** "Men's Advanced", "Mixed Intermediate"; Open categories (any gender) are just "Advanced". */
export const categoryLabel = (d: Division, l: Level) => (d === "OD" ? LEVEL_LABEL[l] : `${DIVISION_LABEL[d]} ${LEVEL_LABEL[l]}`);

export const STATUS_LABEL: Record<TournamentStatus, string> = {
  draft: "Draft",
  open: "Registration open",
  closed: "Registration closed",
  live: "Live",
  completed: "Completed",
  submitted: "Results submitted",
  cancelled: "Cancelled",
};

/** Seedable threshold from the engine (rating_sd <= 0.75). */
export const SEEDABLE_SD = 0.75;

export const fmtRating = (r: number | string | null | undefined) =>
  r === null || r === undefined ? "—" : Number(r).toFixed(2);

/** "likely 5.3–6.3" — the range a player sees next to their number. */
export function ratingRange(rating: number | string | null, sd: number | string | null) {
  if (rating === null || sd === null) return "";
  const r = Number(rating), s = Number(sd);
  const lo = Math.max(1, r - s), hi = Math.min(10, r + s);
  return `${lo.toFixed(1)}–${hi.toFixed(1)}`;
}

/** All dates and times show in Hyderabad time, whatever the server's or
 *  browser's zone — otherwise server and client render different text. */
export const TZ = "Asia/Kolkata";

export function fmtDate(d: string | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  if (!d) return "";
  // plain dates (yyyy-mm-dd) are calendar days: render them as-is, no zone shift
  const date = d.length === 10 ? new Date(`${d}T12:00:00Z`) : new Date(d);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: d.length === 10 ? "UTC" : TZ, ...opts });
}

export function fmtDateRange(a: string, b: string) {
  if (a === b) return fmtDate(a, { weekday: "short" });
  return `${fmtDate(a, { year: undefined })} – ${fmtDate(b)}`;
}

export function fmtTime(d: string | null | undefined) {
  if (!d) return "";
  return new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });
}

/** "7 Dec 2026 · 8:30 pm" for a timestamp. */
export const fmtDateTime = (d: string) => `${fmtDate(d)} · ${fmtTime(d)}`;

/** "1 category", "4 categories". */
export const plural = (n: number | null | undefined, one: string, many = `${one}s`) => {
  const v = n ?? 0;
  return `${v} ${v === 1 ? one : many}`;
};
/** "Krishna Teja" → "Krishna T." — the one short form used on every surface. */
export function shortName(name: string) {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1]![0]!.toUpperCase()}.` : (first ?? "");
}

/** A pair (or a single player) in short form: "Krishna T. & Saran K." */
export const pairName = (names: string[]) => names.map(shortName).join(" & ");

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Pull the YouTube video id out of a watch / share / live link. */
export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|v=|\/live\/|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1]! : null;
}
