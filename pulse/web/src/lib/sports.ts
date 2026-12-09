/** Sports PULSE runs events for. Only padel is rated; pickleball and badminton share
 *  the rally/game engine (lib/pickleball.ts, pb_* in the database). */
export type Sport = "padel" | "pickleball" | "badminton";
export const SPORTS: Sport[] = ["padel", "pickleball", "badminton"];
export const SPORT_LABEL: Record<Sport, string> = { padel: "Padel", pickleball: "Pickleball", badminton: "Badminton" };
export const asSport = (s: unknown): Sport | null => (SPORTS.includes(s as Sport) ? (s as Sport) : null);
/** Game-scored sports: matches are best of N games, scored rally by rally. */
export const isGameSport = (s: string | null | undefined) => s === "pickleball" || s === "badminton";
