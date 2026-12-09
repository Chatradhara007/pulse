import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";

type Client = ReturnType<typeof createPublicClient>;

/**
 * Runs a query for PUBLIC data (the same for every visitor) with the anonymous client and
 * keeps the answer on the server for `seconds`, so most page views skip the database.
 * Only use it for data an anonymous visitor may see; anything per-user stays uncached.
 */
export function cachedPublic<T>(key: (string | number | null | undefined)[], seconds: number, run: (sb: Client) => Promise<T>): Promise<T> {
  const parts = key.map((k) => String(k ?? ""));
  return unstable_cache(() => run(createPublicClient()), ["public", ...parts], { revalidate: seconds })();
}
