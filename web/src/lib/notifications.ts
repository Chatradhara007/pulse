/** Words and a link for each in-app notification kind (data comes from the database). */
export type NoticeRow = { id: number; kind: string; data: Record<string, string | null>; created_at: string; read_at: string | null };

export function describeNotice(n: NoticeRow): { title: string; body: string; href: string } {
  const d = n.data ?? {};
  const t = d.tournament ?? "a tournament";
  const at = d.tournament_id ? `/tournaments/${d.tournament_id}` : "/me#registrations";
  switch (n.kind) {
    case "partner_request":
      return { title: `${d.from_name} wants to partner you`, body: `${d.category} at ${t}. Your team is entered once you accept.`, href: `/me/requests/${d.request_id}` };
    case "partner_declined":
      return { title: `${d.partner} declined your invite`, body: `${d.category} at ${t}. Pick another partner or join the random-teammate pool.`, href: "/me#registrations" };
    case "partner_unavailable":
      return { title: `${d.partner} joined another team`, body: `Your invite for ${t} was closed, so you're free to enter again.`, href: d.tournament_id ? `/tournaments/${d.tournament_id}/register` : "/tournaments" };
    case "partner_withdrew":
      return { title: `${d.partner} withdrew your team`, body: `From ${t}. If registration is still open, you can enter again with someone else.`, href: "/me#registrations" };
    case "registration_confirmed":
      return { title: `You're in: ${t}`, body: `${d.team} are registered for ${d.category}.`, href: at };
    case "registration_waitlisted":
      return { title: `On the waiting list: ${t}`, body: `${d.category} is full. If a team drops out you move up automatically.`, href: at };
    case "waitlist_promoted":
      return { title: `A place opened up: ${t}`, body: `You've moved off the waiting list into ${d.category}.`, href: at };
    case "paired":
      return { title: `You have a teammate: ${t}`, body: `You're paired with ${d.partner} for ${d.category}.`, href: "/me#registrations" };
    case "player_replaced":
      return { title: `Team change: ${t}`, body: `For ${d.category}, ${d.out} was replaced by ${d.in}.`, href: at };
    default:
      return { title: "Update", body: t, href: "/me" };
  }
}
