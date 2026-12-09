import Link from "next/link";
import { Card, cx } from "@/components/ui";

const STEPS = [
  { title: "Sign in", body: "Browse freely. Sign in to register." },
  { title: "Set up your profile", body: "Name, gender and level, so you only see categories you can enter." },
  { title: "Register", body: "Pick a tournament, then a partner or join solo." },
  { title: "Play", body: "Scores are live and your rating updates after every match." },
] as const;

/** Shown only to people who haven't finished joining: tells them what comes next and gives one button for it. */
export function GettingStarted({ signedIn, hasProfile }: { signedIn: boolean; hasProfile: boolean }) {
  if (signedIn && hasProfile) return null;
  const current = signedIn ? 1 : 0;
  const cta = signedIn ? { href: "/me/profile", label: "Set up my profile" } : { href: "/login", label: "Sign in" };
  return (
    <Card className="space-y-4 p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight md:text-xl">New to Pulse? Four steps</h2>
        <Link href={cta.href} className="inline-flex min-h-10 items-center rounded-[10px] bg-brand px-4 text-sm font-semibold text-brand-ink hover:brightness-110">
          {cta.label}
        </Link>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className={cx("flex gap-3 rounded-xl p-3", i === current ? "bg-brand-soft" : i < current ? "opacity-60" : "")}>
            <span className={cx("score grid h-7 w-7 shrink-0 place-items-center rounded-full text-base font-bold",
              i < current ? "bg-brand text-brand-ink" : i === current ? "bg-ink text-bg" : "border border-line text-ink-3")}>
              {i < current ? "✓" : i + 1}
            </span>
            <span className="min-w-0 space-y-0.5">
              <span className="block text-[15px] font-semibold">{s.title}</span>
              <span className="block text-[13px] text-ink-2">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
