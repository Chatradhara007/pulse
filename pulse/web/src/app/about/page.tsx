import { ButtonLink, Card, CourtGraphic, Icon, ICONS } from "@/components/ui";
import { RATINGS_PUBLIC } from "@/lib/flags";

export const metadata = { title: "How PULSE works" };

const STEPS = [
  { icon: ICONS.calendar, title: "Hosts run the event", body: "Categories, registration, draws and court schedules in one place." },
  { icon: ICONS.live, title: "Volunteers score live", body: "Every point is tapped courtside and pushed to every phone in seconds." },
  { icon: ICONS.trophy, title: "Results build your record", body: "Wins, partners and games won add up on your player page after every match." },
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-12">
      <header className="relative overflow-hidden rounded-3xl border border-line bg-surface px-6 py-10 md:px-10">
        <CourtGraphic className="pointer-events-none absolute -right-4 -bottom-20 h-72 text-brand opacity-[0.12]" />
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-3">About</p>
        <h1 className="mt-3 max-w-md text-[32px] font-bold leading-tight tracking-tight md:text-[42px]">How PULSE works</h1>
        <p className="mt-3 max-w-md text-ink-2">The scoring and results platform for padel in Hyderabad, run by The Rally Club.</p>
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <Card key={s.title} className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand"><Icon d={s.icon} /></span>
              <span className="score text-2xl font-bold text-ink-3">0{i + 1}</span>
            </div>
            <p className="font-bold">{s.title}</p>
            <p className="text-sm text-ink-2">{s.body}</p>
          </Card>
        ))}
      </section>

      <section id="ratings" className="scroll-mt-24 space-y-4">
        <h2 className="text-xl font-bold tracking-tight">The PULSE rating</h2>
        {RATINGS_PUBLIC ? (
          <Card className="divide-y divide-line">
            {[
              ["1 to 10", "Every rated player sits on one scale."],
              ["1 point = 65%", "A pair rated 1.00 higher should win about 65% of games."],
              ["Results only", "Ratings come only from real match results. Nobody can set one by hand."],
              ["Sharper with play", "New players start with a wide range that narrows as they play more opponents and partners."],
            ].map(([k, v]) => (
              <div key={k} className="grid gap-1 px-5 py-4 sm:grid-cols-[160px_1fr] sm:gap-4">
                <p className="score text-xl font-bold text-brand">{k}</p>
                <p className="text-sm text-ink-2">{v}</p>
              </div>
            ))}
          </Card>
        ) : (
          <Card className="space-y-2 p-5">
            <p className="font-semibold">Coming soon</p>
            <p className="text-sm text-ink-2">
              The rating is being finalised with our statistics team. Until it&apos;s released, the leaderboard ranks players by
              matches won, and every result you play now will count once ratings go live.
            </p>
          </Card>
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/tournaments">Find a tournament</ButtonLink>
        <ButtonLink href="/leaderboard" variant="secondary">See the leaderboard</ButtonLink>
      </div>
    </div>
  );
}
