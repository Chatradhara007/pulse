import { redirect } from "next/navigation";
import { getWhoami } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { LoginButtons } from "./buttons";

export const metadata = { title: "Sign in" };

/** Ask Supabase Auth whether Google sign-in is switched on, so the button never
 *  sends anyone to a raw "provider is not enabled" error page. */
async function googleEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
      next: { revalidate: 60 },
    });
    if (!res.ok) return false;
    const s = (await res.json()) as { external?: { google?: boolean } };
    return !!s.external?.google;
  } catch {
    return false;
  }
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  const me = await getWhoami();
  if (me.signed_in) redirect(next);
  const error = typeof sp.error === "string" ? sp.error : null;

  return (
    <div className="mx-auto max-w-sm space-y-6 pt-6">
      <div className="space-y-2 text-center">
        <span className="mx-auto block h-12 w-12 rounded-full bg-ball shadow-[inset_-9px_-5px_0_rgba(13,15,17,0.25)]" aria-hidden />
        <h1 className="text-2xl font-extrabold tracking-tight">Sign in to PULSE</h1>
        <p className="text-sm text-ink-2">Browse freely. Sign in to register for tournaments, accept partner requests and see your history.</p>
      </div>
      <LoginButtons next={next} error={error} google={await googleEnabled()} />
    </div>
  );
}
