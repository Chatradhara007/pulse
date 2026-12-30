import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { signInAs, signOut, sql } from "./helpers";

/** A filmed match from consent to deleted clips, through the real screens, the real
 *  worker and real (local) storage. Only the footage is simulated.
 *  Needs Python with vision/requirements.txt and ffmpeg. */
test.describe.configure({ mode: "serial" });
const media = mkdtempSync(join(tmpdir(), "pulse-media-"));
const demo = (step: string) => execFileSync("python", ["../vision/tests/local_demo.py", step, media], { encoding: "utf8" });
let d: { match: string; live: string; tournament: string; points: number; players: Record<string, string> };

test.beforeAll(() => { test.setTimeout(180_000); d = JSON.parse(demo("setup")); });
test.afterAll(() => { test.setTimeout(120_000); try { demo("cleanup"); } finally { rmSync(media, { recursive: true, force: true }); } });

const report = "#report";

test("nothing shows, and the host can't start, before anyone agrees", async ({ page }) => {
  await page.goto(`/matches/${d.match}`);
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await expect(page.locator(report)).toHaveCount(0);

  await signInAs(page, "host1", `/host/m/${d.match}`);
  const card = page.getByTestId("report-card");
  await card.getByLabel("Calibration file").setInputFiles(join(media, "calibration.json"));
  await card.getByRole("button", { name: "Ajay", exact: false }).first().click();
  await card.getByRole("button", { name: "Make the report" }).click();
  await expect(card).toContainText("None of the players has agreed");
});

test("a player agrees on the profile page", async ({ page }) => {
  await signInAs(page, "p11", "/me/profile");
  const box = page.locator("#video");
  const go = box.getByRole("button", { name: "I agree, turn it on" });
  await expect(go).toBeDisabled();                                    // nothing is chosen for them
  await box.getByText("Under 18").click();
  await expect(box.getByRole("button", { name: "My guardian and I agree" })).toBeDisabled();
  await box.getByText("18 or older").click();
  await go.click();
  await expect(box).toContainText("Your video stats are on");
  expect(sql(`select 1 from public.player_video_terms where player_id = '${d.players.p11}' and not is_minor`)).toHaveLength(1);
});

test("the host asks, the worker delivers, the player watches", async ({ page }) => {
  test.setTimeout(240_000);
  for (const u of ["p14", "p20", "p26"]) {
    await signOut(page);
    await signInAs(page, u, "/me/profile");
    await page.locator("#video").getByText("18 or older").click();
    await page.locator("#video").getByRole("button", { name: "I agree, turn it on" }).click();
    await expect(page.locator("#video")).toContainText("Your video stats are on");
  }
  await signOut(page);
  await signInAs(page, "host1", `/host/m/${d.match}`);
  const card = page.getByTestId("report-card");
  await card.locator("fieldset button").first().click();
  await card.getByRole("button", { name: "Make the report" }).click();
  await expect(card).toContainText("Waiting");
  demo("work");
  await page.reload();
  await expect(card, JSON.stringify(sql(`select * from public.vision_jobs where match_id = '${d.match}'`))).toContainText("Ready");

  await signOut(page);
  await signInAs(page, "p11", "/me/notifications");
  await page.getByText("Your match report is ready").first().click();
  await expect(page).toHaveURL(new RegExp(`/matches/${d.match}`));
  const r = page.locator(report);
  await expect(r.getByRole("img", { name: /Where .* spent the match/ })).toHaveCount(4);
  await r.getByRole("button", { name: `Every point (${d.points})` }).click();
  await r.locator("li button").first().click();
  const video = r.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  if (process.env.SHOTS_DIR) await r.screenshot({ path: join(process.env.SHOTS_DIR, "report.png") });

  // a phone's share sheet when there is one, else a download
  const download = page.waitForEvent("download");
  await page.evaluate(() => { Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true }); });
  await r.getByRole("button", { name: "Share clip" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.mp4$/);
  await expect.poll(() => sql(`select 1 from public.report_usage where match_id = '${d.match}'`).length).toBeGreaterThan(0);
});

test("strangers see nothing", async ({ page }) => {
  await page.goto(`/matches/${d.match}`);
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await expect(page.locator(report)).toHaveCount(0);
  await signInAs(page, "p01", `/matches/${d.match}`);
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await expect(page.locator(report)).toHaveCount(0);
});

test("one player stops: their stats and everyone's clips go, files included", async ({ page }) => {
  const files = () => sql(`select name from storage.objects where bucket_id = 'match-clips' and name like '${d.match}/%'`).length;
  expect(files()).toBe(d.points);
  await signInAs(page, "p14", "/me/profile");
  const box = page.locator("#video");
  await box.getByRole("button", { name: "Stop and delete my video data" }).click();
  await box.getByRole("button", { name: "Stop and delete", exact: true }).click();
  await expect(box).toContainText("your stats and clips are deleted");
  demo("work");
  expect(files()).toBe(0);

  await signOut(page);
  await signInAs(page, "p11", `/matches/${d.match}`);
  const r = page.locator(report);
  await expect(r).toContainText("1 of 4 hasn't yet");
  await expect(r.getByRole("img", { name: /Where .* spent the match/ })).toHaveCount(3);
  await expect(r.locator("li")).toHaveCount(0);
});

test("a tap made offline keeps the time it was made", async ({ page, context }) => {
  type Tap = { late: number };
  const taps = () => sql<Tap>(`select extract(epoch from at - (payload ->> 'tapped_at')::timestamptz)::float as late
    from public.score_events where match_id = '${d.live}' and payload ? 'points' order by id`);
  await signInAs(page, "host1", `/host/m/${d.live}`);
  const point = page.getByRole("button", { name: /point/i }).first();
  await point.click();
  await expect.poll(() => taps().length).toBe(1);
  expect(Math.abs(taps()[0]!.late)).toBeLessThan(5);

  await context.setOffline(true);
  await point.click();
  await page.waitForTimeout(6000);                       // the match goes on without internet
  await context.setOffline(false);
  await expect.poll(() => taps().length, { timeout: 30_000 }).toBe(2);
  expect(taps()[1]!.late).toBeGreaterThan(5);            // arrived late, but the true time is stored
});
