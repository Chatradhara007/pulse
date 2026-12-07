import { NextResponse } from "next/server";
import { MATCH_SELECT } from "@/lib/queries";
import { createPublicClient, LIVE_CACHE_HEADERS } from "@/lib/supabase/public";

/** Every match of a tournament: first load for live screens, and their
 *  fallback when the live connection drops. Public and CDN-cached. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, ctx: RouteContext<"/api/tournaments/[id]/matches">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data, error } = await createPublicClient().from("matches").select(MATCH_SELECT)
    .eq("tournament_id", id).limit(1000);
  if (error) {
    console.error("api error", error.message);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
  return NextResponse.json(data ?? [], { headers: LIVE_CACHE_HEADERS });
}
