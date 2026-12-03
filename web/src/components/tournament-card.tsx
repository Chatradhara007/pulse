import Link from "next/link";
import { type Sport, SPORT_LABEL } from "@/lib/sports";
import { cx, LiveBadge, Pill } from "@/components/ui";
import { RATINGS_PUBLIC } from "@/lib/flags";
import { fmtDateRange, plural, STATUS_LABEL, type TournamentStatus } from "@/lib/format";

export interface TournamentRow {
  id: string;
  name: string;
  venue: string;
  starts_on: string;
  ends_on: string;
  status: TournamentStatus;
  recognised: boolean;
  registration_closes_at: string | null;
  sport?: string;
  is_test?: boolean;
  tournament_categories?: { id: string }[];
}

export const TOURNAMENT_SELECT =
  "id, name, venue, starts_on, ends_on, status, recognised, registration_closes_at, sport, is_test, tournament_categories(id)";

export function TournamentCard({ t, href }: { t: TournamentRow; href?: string }) {
  const d = new Date(`${t.starts_on}T12:00:00Z`);
  const hot = t.status === "live" || t.status === "open";
  return (
    <Link href={href ?? `/tournaments/${t.id}`}
      className={cx("group flex items-center gap-4 rounded-2xl border bg-surface p-4 transition hover:-translate-y-px hover:border-ink-3",
        t.status === "live" ? "border-live/40" : "border-line")}>
      <div className={cx("flex w-14 shrink-0 flex-col items-center rounded-xl py-2", hot ? "bg-brand-soft text-brand" : "bg-surface-2")}>
        <span className="score text-[28px] font-bold leading-none">{d.getUTCDate()}</span>
        <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">{d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[17px] font-bold">{t.name}</p>
        <p className="truncate text-sm text-ink-2">{t.venue || "Hyderabad"} · {fmtDateRange(t.starts_on, t.ends_on)}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {t.is_test && <Pill tone="warn">Test</Pill>}
          {t.sport && t.sport !== "padel" && <SportPill sport={t.sport} />}
          {t.status === "live" ? <LiveBadge /> :
            <Pill tone={t.status === "open" ? "brand" : "neutral"}>{STATUS_LABEL[t.status]}</Pill>}
          {t.tournament_categories && t.tournament_categories.length > 0 && (
            <Pill>{plural(t.tournament_categories.length, "category", "categories")}</Pill>
          )}
          {RATINGS_PUBLIC && t.recognised && <Pill tone="brand">Rated</Pill>}
        </div>
      </div>
      <span className="hidden text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink sm:block" aria-hidden>→</span>
    </Link>
  );
}

/** Marks a pickleball or badminton event (padel is the default and carries no badge). */
export function SportPill({ sport }: { sport: string }) {
  const tone = sport === "badminton" ? "bg-lv-beg-soft text-lv-beg" : "bg-lv-pro-soft text-lv-pro";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ${tone}`}>{SPORT_LABEL[sport as Sport] ?? sport}</span>;
}
