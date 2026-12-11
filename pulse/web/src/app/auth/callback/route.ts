import { NextResponse } from "next/server";
import { originOf } from "@/lib/origin";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

/** Google OAuth lands here with ?code=…; swap it for a session cookie. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, originOf(request)));
  }
  return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent("Sign-in didn't complete. Please try again.")}`, originOf(request)));
}
