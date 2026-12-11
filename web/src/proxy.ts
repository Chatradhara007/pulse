import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

/** Keeps the Supabase session fresh on every page request. Authorisation is
 *  NOT decided here — the database enforces every rule (RLS + RPC checks). */
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // One address only in production. A login cookie belongs to one address, and payments and
  // sign-in always come back to NEXT_PUBLIC_SITE_URL: someone browsing on a *.vercel.app alias
  // would look signed out the moment they returned. Send every other address to the real one.
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_ENV === "production" && site && /^https?:\/\//.test(site)) {
    const canonical = new URL(site);
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
    if (host && host !== canonical.host) {
      return NextResponse.redirect(new URL(path + request.nextUrl.search, canonical.origin), 308);
    }
  }
  // Supabase sends people to its Site URL (?code=… on any page) when the requested return
  // address isn't on its allow list. Finish that sign-in properly instead of dropping the code.
  const code = request.nextUrl.searchParams.get("code");
  // Only the home page: invite and food links use ?code= for their own purposes.
  if (code && path === "/" && request.method === "GET") {
    const to = new URL("/auth/callback", request.nextUrl.origin);
    to.searchParams.set("code", code);
    to.searchParams.set("next", "/");
    return NextResponse.redirect(to, 307);
  }
  // signed-out visitors have no session to refresh: skip the auth round trip entirely
  if (!request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    // diagnostic: tells "the browser didn't send the login cookie" apart from "the cookie was rejected"
    if (path.startsWith("/host/register/done")) console.warn("auth: payment return arrived without a login cookie", path);
    return NextResponse.next({ request });
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );
  // refreshes the session cookie when needed; verifies the token locally where it can
  const { error } = await supabase.auth.getClaims();
  // diagnostic: a failure here makes the client delete the login cookie (the visitor looks signed out)
  if (error) console.warn("auth: session check failed", path, error.name, "code" in error ? error.code : undefined, "status" in error ? error.status : undefined, error.message);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
