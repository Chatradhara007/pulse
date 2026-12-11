import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, cx, Empty, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { describeNotice, type NoticeRow } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/server";
import { MarkRead } from "./mark-read";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const me = await getWhoami();
  if (!me.signed_in) redirect("/login?next=/me/notifications");
  if (!me.player_id) redirect("/me/profile?next=/me/notifications");

  const supabase = await createClient();
  const { data } = await supabase.from("notifications")
    .select("id, kind, data, created_at, read_at").order("created_at", { ascending: false }).limit(50);
  const rows = (data ?? []) as unknown as NoticeRow[];
  const newest = rows.find((r) => !r.read_at)?.id ?? null;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeader back={{ href: "/me", label: "Me" }} title="Notifications" />
      {newest !== null && <MarkRead upto={rows[0].id} />}
      {rows.length === 0 ? (
        <Empty title="Nothing yet">Partner invites and registration updates show up here.</Empty>
      ) : (
        <Card className="divide-y divide-line">
          {rows.map((n) => {
            const x = describeNotice(n);
            return (
              <Link key={n.id} href={x.href} className="flex gap-3 p-4 transition hover:bg-surface-2">
                <span className={cx("mt-2 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-brand")} aria-hidden />
                <span className="min-w-0">
                  <span className={cx("block text-[15px]", n.read_at ? "font-medium" : "font-bold")}>{x.title}</span>
                  <span className="block text-sm text-ink-2">{x.body}</span>
                  <span className="mt-1 block text-xs text-ink-3">
                    {new Date(n.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                    {!n.read_at && <span className="sr-only"> · unread</span>}
                  </span>
                </span>
              </Link>
            );
          })}
        </Card>
      )}
    </div>
  );
}
