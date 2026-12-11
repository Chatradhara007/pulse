/**
 * Site-wide switches.
 *
 * RATINGS_PUBLIC: PULSE rating sections show everywhere by default. While no rating
 * run is published yet, each rating spot shows a "pending" state, and lists fall back
 * to results (wins, win rate, games won) so no page is empty. Set
 * NEXT_PUBLIC_SHOW_RATINGS=false to hide every rating from players and the public.
 */
export const RATINGS_PUBLIC = process.env.NEXT_PUBLIC_SHOW_RATINGS !== "false";
