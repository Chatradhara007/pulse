import { test } from "@playwright/test";
import { signInAs, sql } from "./helpers";

// Not a test: captures screens for design review. Run explicitly.
test("screens", async ({ page }) => {
  const dir = process.env.SHOT_DIR ?? "test-results/shots";
  const up = sql<{ id: string }>(`select id from public.tournaments where name = 'PULSE Monsoon Open'`)[0]!.id;
  const live = sql<{ id: string }>(`select m.id from public.matches m join public.tournaments t on t.id = m.tournament_id where t.name = 'Thursday Night Padel' and m.status = 'live' limit 1`)[0]!.id;
  const top = sql<{ player_id: string }>(`select player_id from public.current_ratings order by rating desc limit 1`)[0]!.player_id;
  const snap = async (name: string) => page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  await page.goto("/"); await snap("01-home");
  await page.goto(`/tournaments/${up}`); await snap("02-tournament");
  await page.goto(`/players/${top}`); await snap("03-player");
  await page.goto("/leaderboard"); await snap("04-leaderboard");
  await page.goto("/login"); await snap("05-login");
  await signInAs(page, "p03", `/tournaments/${up}/register`); await snap("06-register");
  await page.goto("/me"); await snap("07-me");
  await page.context().clearCookies();
  await signInAs(page, "host2", `/host/m/${live}`); await snap("08-scoring");
  await page.context().clearCookies();
  await signInAs(page, "admin", "/admin"); await snap("09-admin");
});
