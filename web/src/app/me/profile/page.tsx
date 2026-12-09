import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "../actions";

export const metadata = { title: "My details" };

export default async function ProfilePage({ searchParams }: PageProps<"/me/profile">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : null;
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent("/me/profile")}`);

  let initial = { full_name: "", gender: null as "M" | "F" | null, phone: "", city: "Hyderabad", sports: [] as string[] };   // new players choose
  if (me.player_id) {
    const supabase = await createClient();
    const [{ data: p }, { data: c }] = await Promise.all([
      supabase.from("players").select("full_name, gender, city, sports").eq("id", me.player_id).single(),
      supabase.from("player_contacts").select("phone").eq("player_id", me.player_id).maybeSingle(),
    ]);
    if (p) initial = { full_name: p.full_name, gender: p.gender, phone: c?.phone ?? "", city: p.city, sports: p.sports?.length ? p.sports : ["padel"] };
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <PageHeader back={{ href: "/me", label: "Profile" }} title={me.player_id ? "My details" : "Complete your profile"}
        sub={me.player_id ? undefined : "Needed once, before you can register for tournaments."} />
      <ProfileForm initial={initial} next={next} genderLocked={!!me.player_id} />
    </div>
  );
}
