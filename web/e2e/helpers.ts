import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

/** Run SQL against the local Supabase database and return rows as JSON. */
export function sql<T = Record<string, unknown>>(query: string): T[] {
  const out = execFileSync("docker", ["exec", "supabase_db_pulse", "psql", "-U", "postgres", "-At", "-c",
    `select coalesce(json_agg(_row), '[]') from (${query}) _row`], { encoding: "utf8" });
  return JSON.parse(out.trim()) as T[];
}

/** Sign in with a seeded test account via the local-only dev panel. */
export async function signInAs(page: Page, user: string, next = "/") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  const field = page.getByLabel("Test account");
  await field.fill(user);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

export async function signOut(page: Page) {
  await page.context().clearCookies();
}

const MAILPIT = "http://127.0.0.1:54324/api/v1";

export async function waitForEmail(to: string, subjectIncludes: string, timeoutMs = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to}`)}`);
    const body = (await res.json()) as { messages: { ID: string; Subject: string }[] };
    const hit = body.messages.find((m) => m.Subject.includes(subjectIncludes));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`no email to ${to} with "${subjectIncludes}" within ${timeoutMs} ms`);
}

export async function expectNoServerError(page: Page) {
  await expect(page.locator("text=Application error")).toHaveCount(0);
}
