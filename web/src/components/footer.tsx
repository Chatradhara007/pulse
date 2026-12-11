import Link from "next/link";

/** Site footer. Desktop: three columns. Phones: the bottom bar already holds the main pages,
 *  so the footer shrinks to the name, one line and a row of small links. */
export function Footer() {
  return (
    <footer className="border-t border-line bg-nav">
      {/* phones */}
      <div className="space-y-3 px-4 pb-24 pt-6 text-center md:hidden">
        <p className="flex items-center justify-center gap-2 text-sm font-bold tracking-[0.08em]">
          <span className="inline-block h-4 w-4 rounded-full bg-ball shadow-[inset_-3px_-2px_0_rgba(13,15,17,0.25)]" aria-hidden />
          PULSE
        </p>
        <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[13px]" aria-label="About">
          <Link href="/about" className="text-ink-2">How it works</Link>
          <Link href="/about#ratings" className="text-ink-2">The rating</Link>
          <Link href="/host/register" className="font-semibold text-brand">Host with Pulse</Link>
        </nav>
        <p className="text-[11px] text-ink-3">Run by The Rally Club · Hyderabad</p>
      </div>

      {/* tablet and desktop */}
      <div className="mx-auto hidden max-w-6xl gap-8 px-6 py-10 md:grid md:grid-cols-[2fr_1fr_1fr]">
        <div className="space-y-2">
          <p className="flex items-center gap-2 font-bold tracking-[0.08em]">
            <span className="inline-block h-5 w-5 rounded-full bg-ball shadow-[inset_-4px_-2px_0_rgba(13,15,17,0.25)]" aria-hidden />
            PULSE
          </p>
          <p className="max-w-sm text-sm text-ink-2">Live scores, draws and ratings for padel, pickleball and badminton in Hyderabad. Run by The Rally Club.</p>
        </div>
        <nav className="space-y-2 text-sm" aria-label="Explore">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">Explore</p>
          <Link href="/tournaments" className="block text-ink-2 hover:text-ink">Tournaments</Link>
          <Link href="/leaderboard" className="block text-ink-2 hover:text-ink">Leaderboard</Link>
          <Link href="/tournaments?tab=live" className="block text-ink-2 hover:text-ink">Live now</Link>
        </nav>
        <nav className="space-y-2 text-sm" aria-label="About">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">About</p>
          <Link href="/about" className="block text-ink-2 hover:text-ink">How PULSE works</Link>
          <Link href="/about#ratings" className="block text-ink-2 hover:text-ink">About the rating</Link>
          <Link href="/login" className="block text-ink-2 hover:text-ink">Sign in</Link>
          <Link href="/host/register" className="block font-semibold text-brand hover:underline">Register as host</Link>
        </nav>
      </div>
    </footer>
  );
}
