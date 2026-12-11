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
  const cta = signedIn ? { href: "/me/profile" } : { href: "/login" };
  return (
    <Card className="p-4 md:px-5">
      {/* the whole card is the next step: what to do, how far along you are, and a tap target */}
      <Link href={cta.href} className="group -m-1 flex items-center gap-3.5 rounded-xl p-1">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-brand-ink" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={signedIn ? "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6" : "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"} />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold leading-tight md:text-base">{signedIn ? "Set up your profile" : "Sign in to play"}</span>
          <span className="mt-0.5 block text-[13px] text-ink-2">{signedIn ? "Takes a minute · then you can register" : "Browse freely, sign in to register"}</span>
          <span className="mt-2 flex gap-1" aria-label={`Step ${current + 1} of 4`}>
            {STEPS.map((st, i) => (
              <span key={st.title} className={cx("h-1.5 flex-1 rounded-full", i < current ? "bg-brand" : i === current ? "bg-brand/45" : "bg-line")} />
            ))}
          </span>
        </span>
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
      </Link>
    </Card>
  );
}
