import { NextResponse } from "next/server";
import { MATCH_SELECT } from "@/lib/queries";
import { createPublicClient, LIVE_CACHE_HEADERS } from "@/lib/supabase/public";

export async function GET(_req: Request, ctx: RouteContext<"/api/matches/[id]">) {
  const { id } = await ctx.params;
  const { data, error } = await createPublicClient().from("matches").select(MATCH_SELECT).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? [], { headers: LIVE_CACHE_HEADERS });
}
