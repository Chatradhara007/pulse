import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { initials, type Level, levelLabel } from "@/lib/format";
import { SmartBackLink } from "@/components/smart-back";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cx("rounded-2xl border border-line bg-surface", className)} {...rest}>
      {children}
    </div>
  );
}

export function Section({ title, action, children, className, eyebrow, id }: {
  id?: string; title: ReactNode; action?: ReactNode; children: ReactNode; className?: string; eyebrow?: ReactNode;
}) {
  return (
    <section id={id} className={cx("space-y-3.5", className)}>
      <div className="flex items-end justify-between gap-3">
        <div>
          {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">{eyebrow}</p>}
          <h2 className="text-lg font-bold tracking-tight md:text-xl">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** "See all →" style link used in section headers. */
export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="shrink-0 text-sm font-semibold text-brand hover:underline">{children} →</Link>;
}

/** A row of headline numbers: the first thing a page shows. */
export function StatStrip({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cx("grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4", className)}
      style={{ gap: 1 }}>
      {items.map((x) => (
        <div key={x.label} className="bg-surface px-4 py-3.5 md:px-5 md:py-4">
          <dt className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">{x.label}</dt>
          <dd className="score mt-1 text-[30px] font-bold leading-none md:text-[36px]">{x.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Top-down padel court (10 m x 20 m, service lines 3 m from the glass), drawn
 *  in the current text colour. Used as the brand graphic instead of stock art. */
export function CourtGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 220" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x="10" y="10" width="100" height="200" rx="3" />
      <line x1="10" y1="110" x2="110" y2="110" strokeWidth="3" />
      <line x1="10" y1="40" x2="110" y2="40" />
      <line x1="10" y1="180" x2="110" y2="180" />
      <line x1="60" y1="40" x2="60" y2="180" />
      <circle cx="78" cy="72" r="5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** A small square icon from a single SVG path (the app's own icon set). */
export function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx("h-5 w-5", className)} fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export const ICONS = {
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  live: "M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8",
  calendar: "M7 3v4M17 3v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
  users: "M16 21a4 4 0 0 0-8 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21a4 4 0 0 0-3-3.87M17 5.13a4 4 0 0 1 0 7.75M2 21a4 4 0 0 1 3-3.87M7 5.13a4 4 0 0 0 0 7.75",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  arrow: "M5 12h14M13 6l6 6-6 6",
  check: "M20 6 9 17l-5-5",
} as const;

const LEVEL_STYLE: Record<Level | "none", string> = {
  pro: "bg-lv-pro-soft text-lv-pro",
  medium: "bg-lv-med-soft text-lv-med",
  beginner: "bg-lv-beg-soft text-lv-beg",
  none: "bg-lv-none-soft text-lv-none",
};

export function LevelBadge({ level, prefix, className }: { level: Level | null | undefined; prefix?: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
      LEVEL_STYLE[level ?? "none"], className)}>
      {prefix ? `${prefix} ` : ""}{levelLabel(level)}
    </span>
  );
}

export function Pill({ children, tone = "neutral", className }: {
  children: ReactNode; tone?: "neutral" | "brand" | "live" | "warn" | "danger"; className?: string;
}) {
  const t = {
    neutral: "bg-surface-2 text-ink-2",
    brand: "bg-brand-soft text-brand",
    live: "bg-live-soft text-live",
    warn: "bg-warn-soft text-warn",
    danger: "bg-danger-soft text-danger",
  }[tone];
  return <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap", t, className)}>{children}</span>;
}

export function LiveBadge({ className }: { className?: string }) {
  return (
    <Pill tone="live" className={className}>
      <span className="live-dot inline-block h-2 w-2 rounded-full bg-live" aria-hidden />
      <span className="tracking-[0.08em]">LIVE</span>
    </Pill>
  );
}

export function Avatar({ name, size = 40, url }: { name: string; size?: number; url?: string | null }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" width={size} height={size} className="rounded-full object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-surface-2 font-bold text-ink"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

const BTN = {
  primary: "bg-brand text-brand-ink hover:brightness-110",
  secondary: "border border-line bg-transparent text-ink hover:bg-surface-2",
  danger: "bg-danger text-bg hover:brightness-110",
  ghost: "text-brand hover:bg-brand-soft",
};
const BTN_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-[15px] font-semibold whitespace-nowrap transition " +
  "disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function Button({ variant = "primary", className, ...rest }: ComponentProps<"button"> & { variant?: keyof typeof BTN }) {
  return <button className={cx(BTN_BASE, BTN[variant], className)} {...rest} />;
}

export function ButtonLink({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: keyof typeof BTN }) {
  return <Link className={cx(BTN_BASE, BTN[variant], className)} {...rest} />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Card className="border-dashed px-5 py-10 text-center">
      <p className="text-base font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

export function Notice({ tone = "warn", title, children }: { tone?: "warn" | "danger" | "brand"; title?: string; children: ReactNode }) {
  const t = { warn: "bg-warn-soft text-warn border-warn/30", danger: "bg-danger-soft text-danger border-danger/30", brand: "bg-brand-soft text-brand border-brand/30" }[tone];
  return (
    <div className={cx("rounded-xl border px-4 py-3 text-sm", t)} role={tone === "danger" ? "alert" : "status"}>
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}

const backCls = "-ml-2 inline-flex min-h-9 max-w-full items-center gap-0.5 rounded-lg py-1 pl-1 pr-2.5 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink active:scale-[0.97]";
const chevron = (
  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

<<<<<<< HEAD
/** The one way back, on every page: returns to the page you came from ("Back"); opened
 *  directly from a shared link, it goes to `href` and names that page instead. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <SmartBackLink href={href} label={children} className={backCls} icon={chevron} />;
=======
/** The one way back, on every page: a chevron and the name of the page it returns to. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className={backCls}>{chevron}<span className="truncate">{children}</span></Link>;
>>>>>>> 3e3bfabeba71a4356a29e0989733a0f2128b2203
}

/** Same look, for a step inside a flow (no navigation). */
export function BackButton({ onClick, children = "Back" }: { onClick: () => void; children?: ReactNode }) {
  return <button type="button" onClick={onClick} className={backCls}>{chevron}<span className="truncate">{children}</span></button>;
}

export function PageHeader({ title, sub, back, action }: { title: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; action?: ReactNode }) {
  return (
    <header className="space-y-1.5">
      {back && <BackLink href={back.href}>{back.label}</BackLink>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight md:text-[32px]">{title}</h1>
        {action}
      </div>
      {sub && <div className="text-[15px] text-ink-2">{sub}</div>}
    </header>
  );
}

export const inputCls =
  "w-full min-h-11 rounded-[10px] border border-line bg-surface-2 px-3 py-2.5 text-base text-ink placeholder:text-ink-3 " +
  "focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

/** A headline number: label, big scoreboard value, small note. */
export function Stat({ label, value, of, note, tone }: { label: string; value: ReactNode; of?: ReactNode; note?: ReactNode; tone?: "live" | "warn" }) {
  return (
    <div className="rounded-2xl border border-line px-4 py-3.5 md:px-5 md:py-4">
      <div className="text-[13px] text-ink-2">{label}</div>
      <div className={cx("score text-[34px] font-bold leading-none md:text-[40px]", tone === "live" && "text-live", tone === "warn" && "text-warn")}>
        {value}{of != null && <span className="text-xl text-ink-3 md:text-2xl"> {of}</span>}
      </div>
      {note && <div className="mt-1 text-[13px] text-ink-2">{note}</div>}
    </div>
  );
}


/** Primary switch for a page (Upcoming / Live / Past, or the sport on the leaderboard):
 *  underlined tabs on one hairline, the same look as the menu in the header. */
export function LinkTabs({ label, items }: { label: string; items: { key: string; text: ReactNode; href: string; active: boolean }[] }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0" role="tablist" aria-label={label}>
      <div className="flex min-w-max gap-6 border-b border-line">
        {items.map((x) => (
          <Link key={x.key} href={x.href} scroll={false} role="tab" aria-selected={x.active}
            className={cx("relative inline-flex items-center gap-1.5 pb-3 text-[15px] font-semibold transition-colors",
              x.active ? "text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-[2px] after:rounded-full after:bg-brand" : "text-ink-2 hover:text-ink")}>
            {x.text}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Secondary filters (sport, men / women, level): small chips that all share one height. */
export function FilterChips({ label, items }: { label: string; items: { key: string; text: ReactNode; href: string; active: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={label}>
      {items.map((x) => (
        <Link key={x.key} href={x.href} scroll={false} role="tab" aria-selected={x.active}
          className={cx("inline-flex h-8 items-center whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition",
            x.active ? "border-ink bg-ink text-bg" : "border-line bg-surface text-ink-2 hover:border-ink-3 hover:text-ink")}>
          {x.text}
        </Link>
      ))}
    </div>
  );
}
