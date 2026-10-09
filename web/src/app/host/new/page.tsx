import { NotAllowed } from "@/components/not-allowed";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { TournamentForm } from "../tournament-form";

export const metadata = { title: "New tournament" };

export default async function NewTournament() {
  const me = await getWhoami();
  if (!me.is_host) return <NotAllowed role="host" signedIn={me.signed_in} />;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader back={{ href: "/host", label: "Host" }} title="New tournament"
        sub="It starts as a draft only you can see. Open registration when you're ready." />
      <TournamentForm />
    </div>
  );
}
