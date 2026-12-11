import Link from "next/link";

/** Site footer: where the explanations live, so pages don't need paragraphs. */
export function Footer() {
  return (
    <footer className="border-t border-line bg-nav">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 pb-28 md:grid-cols-[2fr_1fr_1fr] md:px-6 md:pb-10">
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
