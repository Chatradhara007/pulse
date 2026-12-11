import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { InviteView } from "../../types";
import { InviteReply } from "./reply";

export const metadata = { title: "Food stall invite", robots: { index: false, follow: false } };

/** Where the invite email (or WhatsApp link) lands. */
export default async function InvitePage({ params, searchParams }: PageProps<"/partner/invite/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const code = typeof sp.code === "string" ? sp.code : null;
  const me = await getWhoami();
  const supabase = await createClient();
  const { data } = await supabase.rpc("food_invite_view", { p_invite: id, p_code: code });
  const self = `/partner/invite/${id}${code ? `?code=${encodeURIComponent(code)}` : ""}`;
  return (
    <div className="mx-auto max-w-lg">
      <InviteReply v={data as unknown as InviteView | null} code={code} self={self} signedIn={me.signed_in} email={me.email} />
    </div>
  );
}
