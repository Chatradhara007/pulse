"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Notice } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

const DEV_LOGIN = process.env.NEXT_PUBLIC_DEV_LOGIN === "true";

export function LoginButtons({ next, error, google }: { next: string; error: string | null; google: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(error);

  async function signInWithGoogle() {
    setBusy(true);
    setMsg(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setBusy(false);
      setMsg(error.message.includes("provider is not enabled")
        ? "Google sign-in isn't set up on this server yet. Use a test account below (local only)."
        : error.message);
    }
  }

  return (
    <div className="space-y-4">
      {msg && <Notice tone="danger">{msg}</Notice>}
      {!google && (
        <Notice tone="warn" title="Google sign-in isn't switched on yet">
          {DEV_LOGIN
            ? "On this local test setup, use a test account below. Google sign-in works once it's configured (docs/GO_LIVE.md, step A2)."
            : "Please try again later."}
        </Notice>
      )}
      <Button onClick={signInWithGoogle} disabled={busy || !google} variant="secondary" className="w-full text-base">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        Continue with Google
      </Button>
      <p className="text-center text-xs text-ink-3">We use your Gmail only to sign you in and send tournament emails.</p>
      {DEV_LOGIN && <DevLogin next={next} />}
    </div>
  );
}

/** LOCAL DEVELOPMENT ONLY — compiled out unless NEXT_PUBLIC_DEV_LOGIN=true.
 *  Signs in as the seeded test accounts from supabase/seed.sql. */
function DevLogin({ next }: { next: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [custom, setCustom] = useState("p01");
  const accounts = [
    ["admin", "Admin"], ["host1", "Host 1"], ["host2", "Host 2"], ["p01", "Player 1"], ["p02", "Player 2"],
  ] as const;

  async function as(user: string) {
    setErr(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: `${user}@pulse.test`, password: "pulse-dev-123" });
    if (error) { setErr(error.message); return; }
    router.replace(next);
    router.refresh();
  }

  return (
    <Card className="space-y-3 border-dashed p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-warn">Local testing only</p>
      <div className="flex flex-wrap gap-2">
        {accounts.map(([u, label]) => (
          <button key={u} type="button" onClick={() => as(u)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold hover:border-brand">{label}</button>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); as(custom.trim()); }}>
        <input value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Test account"
          className="w-24 rounded-lg border border-line bg-surface px-2 text-sm" />
        <span className="self-center text-sm text-ink-3">@pulse.test</span>
        <button className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-brand-ink">Sign in</button>
      </form>
      {err && <p className="text-sm text-danger">{err}</p>}
    </Card>
  );
}
