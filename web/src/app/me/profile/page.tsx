import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "../actions";
import { VideoChoice } from "./video-choice";

export const metadata = { title: "My details" };

export default async function ProfilePage({ searchParams }: PageProps<"/me/profile">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : null;
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent("/me/profile")}`);

  let initial = { full_name: "", gender: null as "M" | "F" | null, phone: "", city: "Hyderabad", sports: [] as string[] };   // new players choose
  let video: { on: boolean; isMinor: boolean | null; guardian: string; isPublic: boolean } | null = null;
  if (me.player_id) {
    const supabase = await createClient();
    const [{ data: p }, { data: c }, { data: v }] = await Promise.all([
      supabase.from("players").select("full_name, gender, city, sports, video_consent, dossier_public").eq("id", me.player_id).single(),
      supabase.from("player_contacts").select("phone").eq("player_id", me.player_id).maybeSingle(),
      supabase.from("player_video_terms").select("is_minor, guardian_name").eq("player_id", me.player_id).maybeSingle(),
    ]);
    if (p) video = { on: p.video_consent && !!v, isMinor: v?.is_minor ?? null, guardian: v?.guardian_name ?? "", isPublic: p.dossier_public };
    if (p) initial = { full_name: p.full_name, gender: p.gender, phone: c?.phone ?? "", city: p.city, sports: p.sports?.length ? p.sports : ["padel"] };
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <PageHeader back={{ href: "/me", label: "Profile" }} title={me.player_id ? "My details" : "Complete your profile"}
        sub={me.player_id ? undefined : "Needed once, before you can register for tournaments."} />
      <ProfileForm initial={initial} next={next} genderLocked={!!me.player_id} />
      {video && initial.sports.includes("padel") && <VideoChoice {...video} />}
    </div>
  );
}
