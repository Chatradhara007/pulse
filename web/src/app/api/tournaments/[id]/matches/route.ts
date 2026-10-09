import { NextResponse } from "next/server";
import { MATCH_SELECT } from "@/lib/queries";
import { createPublicClient, LIVE_CACHE_HEADERS } from "@/lib/supabase/public";

/** Every match of a tournament: first load for live screens, and their
 *  fallback when the live connection drops. Public and CDN-cached. */
export async function GET(_req: Request, ctx: RouteContext<"/api/tournaments/[id]/matches">) {
  const { id } = await ctx.params;
  const { data, error } = await createPublicClient().from("matches").select(MATCH_SELECT)
    .eq("tournament_id", id).limit(1000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? [], { headers: LIVE_CACHE_HEADERS });
}
