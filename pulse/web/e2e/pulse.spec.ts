import { expect, test } from "@playwright/test";
import { signInAs, signOut, sql, waitForEmail } from "./helpers";

const DIV = { MD: "Men's", WD: "Women's", XD: "Mixed", OD: "Open" } as const;
const LVL = { beginner: "Beginner", medium: "Intermediate", pro: "Advanced" } as const;
type Div = keyof typeof DIV;
type Lvl = keyof typeof LVL;

const accountPlayers = `
  select p.id, p.full_name, p.gender, split_part(u.email, '@', 1) as login
  from public.players p join auth.users u on u.id = p.user_id`;
const upcoming = `select id from public.tournaments where name = 'PULSE Monsoon Open'`;

test.describe.configure({ mode: "serial" });

test("the sandbagging rule: Intermediate + Advanced partner is refused, with the reason", async ({ page }) => {
  const [f] = sql<{ cat: string; division: Div; level: Lvl; t: string; login: string; partner: string }>(`
    with acc as (${accountPlayers})
    select c.id as cat, c.division, c.level, c.tournament_id as t, x.login, y.full_name as partner
    from public.tournament_categories c, acc x, public.players y
    where c.tournament_id = (${upcoming}) and c.level = 'medium' and c.division in ('MD', 'WD')
      and public.player_block_reason(c.id, x.id) is null
      and public.player_level(y.id, c.division) = 'pro' and y.gender = x.gender
      and public.team_block_reason(c.id, x.id, y.id) like 'You can''t play Intermediate with an Advanced partner%'
    limit 1`);
  expect(f, "fixture: a Medium player and a Pro partner").toBeTruthy();

  await signInAs(page, f.login, `/tournaments/${f.t}/register`);
  await page.getByRole("button", { name: new RegExp(`^${DIV[f.division]}\\s*${LVL[f.level]}`) }).click();
  await page.getByLabel("Search players").fill(f.partner);
  const row = page.getByRole("button", { name: new RegExp(f.partner) }).first();
  await expect(row).toBeDisabled();
  await expect(row).toContainText("You can't play Intermediate with an Advanced partner. Change category or partner.");
  await signOut(page);
});

test("register with a partner → email → partner accepts → both confirmed", async ({ page }) => {
  const [f] = sql<{ cat: string; division: Div; level: Lvl; t: string; x_login: string; y_login: string; y_name: string; x_name: string }>(`
    with acc as (${accountPlayers})
    select c.id as cat, c.division, c.level, c.tournament_id as t,
           x.login as x_login, x.full_name as x_name, y.login as y_login, y.full_name as y_name
    from public.tournament_categories c, acc x, acc y
    where c.tournament_id = (${upcoming}) and c.division in ('MD', 'WD') and x.id <> y.id
      and public.team_block_reason(c.id, x.id, y.id) is null
    order by c.level desc
    limit 1`);
  expect(f, "fixture: two eligible account holders").toBeTruthy();

  // 1. the inviter registers
  await signInAs(page, f.x_login, `/tournaments/${f.t}/register`);
  await page.getByRole("button", { name: new RegExp(`^${DIV[f.division]}\\s*${LVL[f.level]}`) }).click();
  await page.getByLabel("Search players").fill(f.y_name);
  await page.getByRole("button", { name: new RegExp(f.y_name) }).first().click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Request sent", { exact: true })).toBeVisible();

  // 2. the partner gets an email
  await waitForEmail(`${f.y_login}@pulse.test`, "wants to partner you");

  // 3. the partner accepts on the website
  await signOut(page);
  await signInAs(page, f.y_login, "/me");
  await expect(page.getByText(`${f.x_name} wants to play`)).toBeVisible();
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("You're registered!")).toBeVisible();

  // 4. both get a confirmation, and the team is on the tournament page
  await waitForEmail(`${f.x_login}@pulse.test`, "You're in");
  await waitForEmail(`${f.y_login}@pulse.test`, "You're in");
  await page.goto(`/tournaments/${f.t}`);
  await expect(page.getByText("You're entered")).toBeVisible();
  await signOut(page);
});

test("live scoring: host taps +1, an anonymous viewer sees it without reloading", async ({ page, browser }) => {
  const [m] = sql<{ id: string; a: number }>(`
    select m.id, coalesce((select games_a from public.match_sets s where s.match_id = m.id order by set_no desc limit 1), 0) as a
    from public.matches m join public.tournaments t on t.id = m.tournament_id
    where t.name = 'Thursday Night Padel' and m.status = 'live' limit 1`);
  expect(m, "fixture: the seeded live match").toBeTruthy();

  const viewer = await browser.newContext();
  const watch = await viewer.newPage();
  await watch.goto(`/matches/${m.id}`);
  await expect(watch.getByText("LIVE").first()).toBeVisible();

  await signInAs(page, "host2", `/host/m/${m.id}`);
  await page.getByRole("button", { name: /^\+1/ }).first().click();
  await expect(page.getByText("Saved. Viewers see changes")).toBeVisible();

  const after = sql<{ a: number }>(`select games_a as a from public.match_sets where match_id = '${m.id}' order by set_no desc limit 1`)[0]!;
  expect(after.a).toBe(m.a + 1);
  // the viewer's page updated by itself (realtime), no reload
  await expect(watch.locator(".tabular").filter({ hasText: String(after.a) }).first()).toBeVisible({ timeout: 10_000 });
  await viewer.close();
  await signOut(page);
});

test("roles: only the admin can grant host access", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByText("Admins only")).toBeVisible();

  await signInAs(page, "p01", "/host");
  await expect(page.getByText("Hosts only")).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByText("Admins only")).toBeVisible();
  await signOut(page);

  await signInAs(page, "admin", "/admin/hosts");
  await page.getByLabel("Gmail address").fill("new.organiser@gmail.com");
  await page.getByLabel("Why (kept in the audit log)").fill("runs the Kondapur weekly");
  await page.getByRole("button", { name: "Grant host access" }).click();
  await expect(page.getByText("new.organiser@gmail.com can now host")).toBeVisible();
  const audit = sql(`select 1 from public.audit_log where action = 'grant_host' and detail->>'email' = 'new.organiser@gmail.com'`);
  expect(audit.length).toBe(1);
  await signOut(page);
});

test("admin recognises a tournament → the engine re-rates inside Supabase", async ({ page }) => {
  const [t] = sql<{ id: string; name: string }>(`select id, name from public.tournaments where status = 'submitted' and not recognised limit 1`);
  expect(t, "fixture: a tournament awaiting review").toBeTruthy();
  const before = sql<{ n: number }>(`select coalesce(max(n_matches), 0) as n from public.rating_runs where status = 'done'`)[0]!.n;

  await signInAs(page, "admin", `/admin/tournaments/${t.id}`);
  page.once("dialog", (d) => d.accept("verified scores with the host"));
  await page.getByRole("button", { name: "Recognise: count toward ratings" }).click();
  await expect(page.getByText("Counts toward ratings")).toBeVisible();

  // the rating job runs in Edge Functions; wait for it to publish
  await expect.poll(() => sql<{ n: number }>(
    `select coalesce(max(n_matches), 0) as n from public.rating_runs where status = 'done' and published`)[0]!.n,
  { timeout: 150_000, intervals: [3000] }).toBeGreaterThan(before);
  await signOut(page);
});
