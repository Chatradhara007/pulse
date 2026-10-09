import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

/** Every main screen renders with zero browser errors (hydration mismatches,
 *  nested links, failed queries all show up here). */
test("no browser errors on any main screen", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${page.url()}: ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message.slice(0, 300)}`));
  const visit = async (u: string) => { await page.goto(u); await page.waitForLoadState("networkidle"); };

  for (const u of ["/login", "/", "/tournaments", "/tournaments?tab=past", "/leaderboard?d=WD", "/leaderboard"]) await visit(u);
  await visit((await page.locator('a[href^="/players/"]').first().getAttribute("href"))!);
  await visit((await page.locator('a[href^="/matches/"]').first().getAttribute("href"))!);
  await signInAs(page, "p01", "/me");
  await visit("/me/profile");
  await page.context().clearCookies();
  await signInAs(page, "host1", "/host");
  await visit((await page.locator('a[href^="/host/t/"]').first().getAttribute("href"))!);
  await page.context().clearCookies();
  await signInAs(page, "admin", "/admin");
  for (const u of ["/admin/tournaments", "/admin/players", "/admin/hosts", "/admin/flags", "/admin/settings", "/admin/audit"]) await visit(u);

  expect(errors, errors.join("\n")).toEqual([]);
});
