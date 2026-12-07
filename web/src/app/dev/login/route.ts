import { NextResponse } from "next/server";
import { originOf } from "@/lib/origin";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

/**
 * LOCAL TESTING ONLY: /dev/login?as=host1&next=/host signs in as a seeded
 * test account and redirects. Lets Player, Host and Admin be opened side by
 * side (each on its own address: localhost, 127.0.0.1, [::1], since browsers
 * keep one login per address). Returns 404 unless NEXT_PUBLIC_DEV_LOGIN=true,
 * which must never be set in production.
 */
export async function GET(request: Request) {
  if (process.env.NEXT_PUBLIC_DEV_LOGIN !== "true" || process.env.VERCEL) {
    return new NextResponse("Not found", { status: 404 });
  }
  const url = new URL(request.url);
  const as = (url.searchParams.get("as") ?? "").replace(/[^a-z0-9]/gi, "");
  const next = safeNext(url.searchParams.get("next"));
  if (!as) return new NextResponse("?as=<test account> required", { status: 400 });

  const supabase = await createClient();
  await supabase.auth.signOut();
  const { error } = await supabase.auth.signInWithPassword({ email: `${as}@pulse.test`, password: "pulse-dev-123" });
  if (error) return new NextResponse("Test sign-in failed.", { status: 400 });
  return NextResponse.redirect(new URL(next, originOf(request)));
}
