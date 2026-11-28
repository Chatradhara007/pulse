import { redirect } from "next/navigation";
import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PartnerHome } from "./home";
import type { Dashboard } from "./types";

export const metadata = { title: "My stall" };

/** A food partner's home: invites, the event they're serving, sales. */
export default async function PartnerPage() {
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent("/partner")}`);
  const supabase = await createClient();
  const { data } = await supabase.rpc("partner_dashboard");
  if (!data) redirect("/partner/setup");
  return <PartnerHome d={data as unknown as Dashboard} />;
}
