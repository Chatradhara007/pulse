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
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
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
    <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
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
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", t, className)}>{children}</span>;
}

export function LiveBadge({ className }: { className?: string }) {
  return (
    <Pill tone="live" className={className}>
      <span className="live-dot inline-block h-2 w-2 rounded-full bg-live" aria-hidden />
      LIVE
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
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-bold text-brand"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

const BTN = {
  primary: "bg-brand text-brand-ink hover:opacity-90",
  secondary: "border border-line bg-surface text-ink hover:bg-surface-2",
  danger: "bg-danger text-white hover:opacity-90",
  ghost: "text-brand hover:bg-brand-soft",
};
const BTN_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition " +
  "disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function Button({ variant = "primary", className, ...rest }: ComponentProps<"button"> & { variant?: keyof typeof BTN }) {
  return <button className={cx(BTN_BASE, BTN[variant], className)} {...rest} />;
}

export function ButtonLink({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: keyof typeof BTN }) {
  return <Link className={cx(BTN_BASE, BTN[variant], className)} {...rest} />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Card className="px-5 py-8 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

export function Notice({ tone = "warn", title, children }: { tone?: "warn" | "danger" | "brand"; title?: string; children: ReactNode }) {
  const t = { warn: "bg-warn-soft text-warn", danger: "bg-danger-soft text-danger", brand: "bg-brand-soft text-brand" }[tone];
  return (
    <div className={cx("rounded-xl px-4 py-3 text-sm", t)} role={tone === "danger" ? "alert" : "status"}>
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}

export function PageHeader({ title, sub, back, action }: { title: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; action?: ReactNode }) {
  return (
    <header className="space-y-1">
      {back && <Link href={back.href} className="text-sm font-medium text-brand">← {back.label}</Link>}
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {action}
      </div>
      {sub && <div className="text-sm text-ink-2">{sub}</div>}
    </header>
  );
}

export const inputCls =
  "w-full min-h-11 rounded-xl border border-line bg-surface px-3 py-2.5 text-base text-ink placeholder:text-ink-3 " +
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
