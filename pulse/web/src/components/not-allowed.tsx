import { ButtonLink, Empty } from "@/components/ui";

/** Shown when someone opens /host or /admin without the role. The database
 *  would refuse their actions anyway; this just explains it. */
export function NotAllowed({ role, signedIn }: { role: "host" | "admin"; signedIn: boolean }) {
  return (
    <div className="mx-auto max-w-md pt-6">
      <Empty
        title={role === "host" ? "Hosts only" : "Admins only"}
        action={role === "host"
          ? <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink href="/host/register">See host plans</ButtonLink>
              {!signedIn && <ButtonLink href={`/login?next=/${role}`} variant="secondary">Sign in</ButtonLink>}
            </div>
          : signedIn ? <ButtonLink href="/" variant="secondary">Go home</ButtonLink>
          : <ButtonLink href={`/login?next=/${role}`}>Sign in</ButtonLink>}>
        {role === "host"
          ? "Host access lets you run tournaments and enter live scores. Choose a host plan for your Gmail, or ask the PULSE admin."
          : "This area is for the PULSE administrator."}
      </Empty>
    </div>
  );
}
