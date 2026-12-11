import { redirect } from "next/navigation";
import { getWhoami } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import type { Dashboard } from "../types";
import { PartnerSetup } from "./setup";

export const metadata = { title: "Set up your food place" };

export default async function SetupPage({ searchParams }: PageProps<"/partner/setup">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? safeNext(sp.next, "/partner") : null;
  const self = `/partner/setup${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent(self)}`);
  const supabase = await createClient();
  const { data } = await supabase.rpc("partner_dashboard");
  const d = data as unknown as Dashboard | null;
  const step = sp.step === "2" ? 2 : sp.step === "3" ? 3 : 1;
  return (
    <div className="mx-auto max-w-lg">
      <PartnerSetup existing={d ? { partner: d.partner, items: d.items } : null} email={me.email ?? ""} next={next} startStep={d ? step : 1} />
    </div>
  );
}
