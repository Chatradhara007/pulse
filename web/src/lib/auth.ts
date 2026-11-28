import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export interface Whoami {
  signed_in: boolean;
  email: string | null;
  player_id: string | null;
  is_host: boolean;
  is_admin: boolean;
  is_scorer: boolean;
  is_food_partner?: boolean;
}

const ANON: Whoami = { signed_in: false, email: null, player_id: null, is_host: false, is_admin: false, is_scorer: false };

/** The caller's identity and roles, as the DATABASE sees them (one call per
 *  request). Used only to decide what to show — the database enforces access. */
export const getWhoami = cache(async (): Promise<Whoami> => {
  const supabase = await createClient();
  // one round trip: the database reads the caller from the session token itself
  const { data } = await supabase.rpc("whoami");
  return (data as unknown as Whoami | null) ?? ANON;
});

/** The signed-in user's id, read from the session token (no extra database trip). */
export const getUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return (data?.claims?.sub as string | undefined) ?? null;
});

/** Pages render in parallel with their layout, so a layout check alone does
 *  not stop a page's own queries from running. Every admin page calls this
 *  first; the layout shows the "Admins only" message. */
export async function isAdmin(): Promise<boolean> {
  return (await getWhoami()).is_admin;
}
