import { createClient as createSupabase } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** Anonymous, cookie-less client for PUBLIC data only. Responses built with
 *  it are identical for every visitor, so the CDN can cache and share them. */
export function createPublicClient() {
  return createSupabase<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Shared by thousands of viewers: the CDN serves one copy for 2 s and a
 *  slightly stale one for 5 s more while it refreshes. */
export const LIVE_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=2, stale-while-revalidate=5",
} as const;
