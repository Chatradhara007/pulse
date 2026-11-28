import { createClient } from "@/lib/supabase/server";
import { BrandReply, type BrandInviteView } from "./reply";

export const metadata = { title: "Partnership invite", robots: { index: false, follow: false } };

/** Where a brand's invite link lands. No account needed: the code in the link is the key. */
export default async function BrandInvitePage({ params, searchParams }: PageProps<"/brand/invite/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const code = typeof sp.code === "string" ? sp.code : "";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("brand_invite_view", { p_invite: id, p_code: code });
  return (
    <div className="mx-auto max-w-lg">
      <BrandReply v={(data as unknown as BrandInviteView | null) ?? null} id={id} code={code} error={error?.message ?? null} />
    </div>
  );
}
