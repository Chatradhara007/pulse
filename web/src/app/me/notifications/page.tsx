import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { describeNotice, type NoticeRow } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/server";
import { MarkRead } from "./mark-read";
import { NotificationList, type NoticeItem } from "./list";

export const metadata = { title: "Notifications" };

/** Relative time and Today / Yesterday / Earlier groups, worked out on the server in India time. */
function toItems(rows: NoticeRow[]): NoticeItem[] {
  const now = Date.now();
  const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const today = dayKey(new Date(now));
  const yesterday = dayKey(new Date(now - 86_400_000));
  return rows.map((n) => {
    const at = new Date(n.created_at);
    const mins = Math.max(0, Math.round((now - at.getTime()) / 60_000));
    const key = dayKey(at);
    const when = mins < 1 ? "Just now" : mins < 60 ? `${mins} min ago` : mins < 360 ? `${Math.round(mins / 60)} h ago`
      : at.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    return { id: n.id, kind: n.kind, ...describeNotice(n), when, unread: !n.read_at,
      group: key === today ? "Today" : key === yesterday ? "Yesterday" : "Earlier" };
  });

}

export default async function NotificationsPage() {
  const me = await getWhoami();
  if (!me.signed_in) redirect("/login?next=/me/notifications");
  if (!me.player_id) redirect("/me/profile?next=/me/notifications");

  const supabase = await createClient();
  const { data } = await supabase.from("notifications")
    .select("id, kind, data, created_at, read_at").order("created_at", { ascending: false }).limit(50);
  const rows = (data ?? []) as unknown as NoticeRow[];
  const newest = rows.find((r) => !r.read_at)?.id ?? null;
  // Opening the list reads everything in it. Saved here on the server before the page is sent,
  // so the bell is already clear when it next checks; this view still highlights what was new.
  if (newest !== null) await supabase.rpc("mark_notifications_read", { p_upto: rows[0].id });

  const items = toItems(rows);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeader back={{ href: "/", label: "Home" }} title="Notifications" />
      {newest !== null && <MarkRead upto={rows[0].id} />}
      <NotificationList initial={items} />
    </div>
  );
}
