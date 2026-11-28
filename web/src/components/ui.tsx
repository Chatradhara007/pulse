import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { initials, type Level, levelLabel } from "@/lib/format";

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

export function Section({ title, action, children, className }: {
  title: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cx("space-y-3", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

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

export function PageHeader({ title, sub, back, action }: { title: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; action?: ReactNode }) {
  return (
    <header className="space-y-1.5">
      {back && <Link href={back.href} className="text-sm font-medium text-ink-2 hover:text-ink">← {back.label}</Link>}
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
