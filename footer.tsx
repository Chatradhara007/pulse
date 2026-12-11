import Link from "next/link";

/** Site footer: one slim line. The main pages are already in the header (and the bottom bar on
 *  phones), so the footer only carries the explainers and the host sign-up. */
export function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 pb-24 text-sm md:flex-row md:items-center md:justify-between md:px-6 md:pb-6">
        <p className="flex items-center gap-2 text-ink-3">
          <span className="inline-block h-4 w-4 rounded-full bg-ball shadow-[inset_-3px_-2px_0_rgba(13,15,17,0.25)]" aria-hidden />
          <span className="font-bold tracking-[0.08em] text-ink">PULSE</span>
          <span>· Padel, pickleball and badminton in Hyderabad</span>
        </p>
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label="About">
          <Link href="/about" className="text-ink-2 hover:text-ink">How it works</Link>
          <Link href="/about#ratings" className="text-ink-2 hover:text-ink">About the rating</Link>
          <Link href="/host/register" className="font-semibold text-ink hover:underline">Host with Pulse</Link>
        </nav>
      </div>
    </footer>
  );
}
