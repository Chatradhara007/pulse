/**
 * Transactional email copy. Short, plain, one clear button — people read
 * these on a phone between matches.
 */

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

type Data = Record<string, unknown>;

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const fmtDate = (d: unknown) => {
  if (!d) return "";
  const t = new Date(String(d) + "T00:00:00");
  return t.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

function layout(site: string, title: string, lines: string[], button?: { label: string; href: string }): string {
  const body = lines.map((l) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#1f2933">${l}</p>`).join("");
  const btn = button
    ? `<p style="margin:24px 0"><a href="${esc(button.href)}" style="background:#0f766e;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:600;font-size:16px;display:inline-block">${esc(button.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:14px;padding:28px">
<tr><td>
<p style="margin:0 0 18px;font-weight:800;letter-spacing:.08em;color:#0f766e">PULSE PADEL</p>
<h1 style="margin:0 0 16px;font-size:22px;color:#111827">${esc(title)}</h1>
${body}${btn}
<p style="margin:24px 0 0;font-size:13px;color:#6b7280">You're getting this because you have a PULSE account. <a href="${esc(site)}" style="color:#6b7280">${esc(site.replace(/^https?:\/\//, ""))}</a></p>
</td></tr></table></td></tr></table></body></html>`;
}

const plain = (title: string, lines: string[], button?: { label: string; href: string }) =>
  [title, "", ...lines.map((l) => l.replace(/<[^>]+>/g, "")), ...(button ? ["", `${button.label}: ${button.href}`] : [])].join("\n");

export function render(template: string, d: Data, site: string): Rendered {
  const mk = (subject: string, title: string, lines: string[], button?: { label: string; href: string }) => ({
    subject, html: layout(site, title, lines, button), text: plain(title, lines, button),
  });

  switch (template) {
    case "partner_request":
      return mk(`${d.from_name} wants to partner you — ${d.tournament}`, "You've been asked to partner up", [
        `<b>${esc(d.from_name)}</b> wants to play <b>${esc(d.category)}</b> with you at <b>${esc(d.tournament)}</b> (${esc(fmtDate(d.starts_on))}).`,
        "Your team is registered once you accept. The request expires in 48 hours.",
      ], { label: "Accept or decline", href: `${site}/me/requests/${d.request_id}` });
    case "registration_confirmed":
      return mk(`You're in — ${d.tournament}`, "Registration confirmed", [
        `<b>${esc(d.team)}</b> are registered for <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b>.`,
        `${esc(fmtDate(d.starts_on))}${d.venue ? ` · ${esc(d.venue)}` : ""}`,
        "The host will publish the draw and match times before the event.",
      ], { label: "See my registrations", href: `${site}/me` });
    case "partner_declined":
      return mk(`${d.partner} declined — ${d.tournament}`, "Your partner request was declined", [
        `<b>${esc(d.partner)}</b> can't play <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b> with you.`,
        "You can pick another partner, or join the random-teammate pool.",
      ], { label: "Find another partner", href: `${site}/tournaments` });
    case "partner_unavailable":
      return mk(`${d.partner} is no longer available — ${d.tournament}`, "Your partner request was closed", [
        `<b>${esc(d.partner)}</b> has teamed up with someone else for <b>${esc(d.tournament)}</b>.`,
        "You can pick another partner, or join the random-teammate pool.",
      ], { label: "Find another partner", href: `${site}/tournaments` });
    case "partner_withdrew":
      return mk(`${d.partner} withdrew — ${d.tournament}`, "Your partner withdrew", [
        `<b>${esc(d.partner)}</b> withdrew your team from <b>${esc(d.tournament)}</b>.`,
        "If registration is still open you can enter again with someone else.",
      ], { label: "Open PULSE", href: `${site}/me` });
    case "paired":
      return mk(`You've been paired — ${d.tournament}`, "You have a teammate", [
        `The host paired you with <b>${esc(d.partner)}</b> for <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b>.`,
      ], { label: "See my registrations", href: `${site}/me` });
    case "registration_waitlisted":
      return mk(`You're on the waiting list — ${d.tournament}`, "You're on the waiting list", [
        `<b>${esc(d.team)}</b> are on the waiting list for <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b>. The category is full.`,
        "If a team drops out, the next team on the list gets the place automatically and we'll email you straight away.",
      ], { label: "See the tournament", href: `${site}/tournaments/${d.tournament_id}` });
    case "waitlist_promoted":
      return mk(`A place opened up — you're in! ${d.tournament}`, "You're in", [
        `A team dropped out, so you've moved off the waiting list into <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b> (${esc(fmtDate(d.starts_on))}).`,
        "If you can no longer play, please withdraw so the next team gets the place.",
      ], { label: "My registrations", href: `${site}/me` });
    case "draw_published":
      return mk(`The draw is out — ${d.tournament}`, "The draw is published", [
        `The draw for <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b> is out, with your group, opponents and match times.`,
      ], { label: "See the draw", href: `${site}/tournaments/${d.tournament_id}?tab=draw` });
    case "tournament_cancelled":
      return mk(`Cancelled: ${d.tournament}`, "This tournament has been cancelled", [
        `<b>${esc(d.tournament)}</b> (${esc(fmtDate(d.starts_on))}) has been cancelled by the organiser.`,
        `Reason: ${esc(d.reason)}`,
        "Contact the organiser about any entry fee you paid.",
      ]);
    case "tournament_rescheduled":
      return mk(`New dates — ${d.tournament}`, "The tournament has moved", [
        `<b>${esc(d.tournament)}</b> now runs ${esc(fmtDate(d.starts_on))}${d.ends_on && d.ends_on !== d.starts_on ? ` to ${esc(fmtDate(d.ends_on))}` : ""}.`,
        `Reason: ${esc(d.reason)}`,
        "If you can't make the new dates, please withdraw so someone on the waiting list can play.",
      ], { label: "See the tournament", href: `${site}/tournaments/${d.tournament_id}` });
    case "host_message":
      return mk(`Message from the organiser — ${d.tournament}`, `${String(d.tournament)}: a message from the organiser`, [
        esc(d.message).replace(/\n/g, "<br>"),
      ], { label: "See the tournament", href: `${site}/tournaments/${d.tournament_id}` });
    case "player_replaced":
      return mk(`Team change — ${d.tournament}`, "Your team has changed", [
        `For <b>${esc(d.category)}</b> at <b>${esc(d.tournament)}</b>, the organiser replaced <b>${esc(d.out)}</b> with <b>${esc(d.in)}</b>.`,
        "Matches already played keep their original players. Upcoming matches now show the new team.",
      ], { label: "See the draw", href: `${site}/tournaments/${d.tournament_id}?tab=draw` });
    case "admin_review":
      return mk(`Results submitted — ${d.tournament}`, "A tournament needs review", [
        `<b>${esc(d.tournament)}</b> has submitted results. Decide whether it counts toward ratings.`,
      ], { label: "Review in Admin", href: `${site}/admin/tournaments/${d.tournament_id}` });
    default:
      throw new Error(`unknown email template: ${template}`);
  }
}
