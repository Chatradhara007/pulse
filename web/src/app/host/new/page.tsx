import { NotAllowed } from "@/components/not-allowed";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { SportChooser } from "./sport";

export const metadata = { title: "New tournament" };

export default async function NewTournament({ searchParams }: PageProps<"/host/new">) {
  const me = await getWhoami();
  if (!me.is_host) return <NotAllowed role="host" signedIn={me.signed_in} />;
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader back={{ href: "/host", label: "Host" }} title="New tournament"
        sub="It starts as a draft only you can see. Open registration when you're ready." />
      <SportChooser initial={sp.sport === "pickleball" ? "pickleball" : "padel"} />
    </div>
  );
}
