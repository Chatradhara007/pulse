import Link from "next/link";
import { cx, LiveBadge, Pill } from "@/components/ui";
import { fmtDateRange, STATUS_LABEL, type TournamentStatus } from "@/lib/format";

export interface TournamentRow {
  id: string;
  name: string;
  venue: string;
  starts_on: string;
  ends_on: string;
  status: TournamentStatus;
  recognised: boolean;
  registration_closes_at: string | null;
  tournament_categories?: { id: string }[];
}

export const TOURNAMENT_SELECT =
  "id, name, venue, starts_on, ends_on, status, recognised, registration_closes_at, tournament_categories(id)";

export function TournamentCard({ t, href }: { t: TournamentRow; href?: string }) {
  const d = new Date(`${t.starts_on}T12:00:00Z`);
  return (
    <Link href={href ?? `/tournaments/${t.id}`}
      className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition hover:border-brand/50">
      <div className="flex w-14 shrink-0 flex-col items-center rounded-xl bg-brand-soft py-2 text-brand">
        <span className="text-[11px] font-bold uppercase">{d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</span>
        <span className="text-2xl font-black leading-none">{d.getUTCDate()}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">{t.name}</p>
        <p className="truncate text-sm text-ink-2">{t.venue || "Hyderabad"} · {fmtDateRange(t.starts_on, t.ends_on)}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {t.status === "live" ? <LiveBadge /> :
            <Pill tone={t.status === "open" ? "brand" : "neutral"}>{STATUS_LABEL[t.status]}</Pill>}
          {t.tournament_categories && (
            <Pill>{t.tournament_categories.length} {t.tournament_categories.length === 1 ? "category" : "categories"}</Pill>
          )}
          {t.recognised && <Pill tone="brand" className={cx()}>Rated</Pill>}
        </div>
      </div>
    </Link>
  );
}
