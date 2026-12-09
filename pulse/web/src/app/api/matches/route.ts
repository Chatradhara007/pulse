import { NextResponse } from "next/server";
import { MATCH_SELECT } from "@/lib/queries";
import { createPublicClient, LIVE_CACHE_HEADERS } from "@/lib/supabase/public";

/** /api/matches?status=live: everything being played right now. */
export async function GET(req: Request) {
  const status = new URL(req.url).searchParams.get("status");
  if (status !== "live") return NextResponse.json({ error: "only ?status=live is supported" }, { status: 400 });
  const { data, error } = await createPublicClient().from("matches").select(MATCH_SELECT).eq("status", "live").limit(200);
  if (error) {
    console.error("api error", error.message);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
  return NextResponse.json(data ?? [], { headers: LIVE_CACHE_HEADERS });
}
