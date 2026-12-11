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
    case "host_access_granted": {
      const what = d.quota == null ? "unlimited tournaments" : `${esc(d.quota)} ${Number(d.quota) === 1 ? "tournament" : "tournaments"}`;
      const until = d.ends_at
        ? `until <b>${esc(new Date(String(d.ends_at)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }))}</b>`
        : "with no end date: it lasts until you end your tournament";
      return mk(`You can host on PULSE — ${d.plan}`, "Payment received. You're a host.", [
        `Thanks${d.name ? `, ${esc(d.name)}` : ""}. Your <b>${esc(d.plan)}</b> plan (₹${esc(d.amount)}) is active: ${what}, ${until}.`,
        "Run one tournament at a time. A tournament counts as done when you press <b>Submit results</b>; until then you stay its host, even if the plan ends.",
        `Payment reference: ${esc(d.payment_id)}`,
      ], { label: "Create a tournament", href: `${site}/host/new` });
    }
    case "admin_payment_issue":
      return mk(`Payment needs a look: ${d.buyer ?? "unknown checkout"}`, "A host payment needs a person", [
        `<b>${esc(d.problem)}</b>`,
        `Buyer: ${esc(d.name)} · ${esc(d.buyer)} · ${esc(d.phone)}. Plan ${esc(d.plan)}, ₹${esc(d.amount)}.`,
        `Razorpay payment: ${esc(d.payment_id)} · checkout ${esc(d.application_id)}`,
        "Check the payment in the Razorpay dashboard. If the money arrived, press Mark paid; if it was paid twice, refund one.",
      ], { label: "Open host checkouts", href: `${site}/admin/hosts` });
    case "host_access_ended":
      return mk(`Your ${d.plan} host plan has ended`, "Your host plan has ended", [
        `Your <b>${esc(d.plan)}</b> plan has run its course and all its tournaments are ended. Your tournaments and results stay on PULSE.`,
        "To host again, choose a new plan.",
      ], { label: "See host plans", href: `${site}/host/register` });
    case "admin_review":
      return mk(`Results submitted — ${d.tournament}`, "A tournament needs review", [
        `<b>${esc(d.tournament)}</b> has submitted results. Decide whether it counts toward ratings.`,
      ], { label: "Review in Admin", href: `${site}/admin/tournaments/${d.tournament_id}` });
    case "food_invite": {
      const dates = d.ends_on && d.ends_on !== d.starts_on ? `${fmtDate(d.starts_on)} to ${fmtDate(d.ends_on)}` : fmtDate(d.starts_on);
      const crowd = Number(d.players) > 0 ? ` About ${esc(d.players)} players, plus their guests.` : "";
      return mk(`${d.tournament} invites you to set up a food stall`, `You're invited to set up a food stall`, [
        `<b>${esc(d.host)}</b> would like <b>${esc(d.place)}</b> at <b>${esc(d.tournament)}</b>, ${esc(dates)}${d.venue ? ` at ${esc(d.venue)}` : ""}.${crowd}`,
        ...(d.note ? [`Their note: “${esc(d.note)}”`] : []),
        "Players order from their phones, orders ring on yours, and they pay you directly by UPI or at your counter. Accept or decline within 48 hours.",
      ], { label: "See the invite", href: `${site}/partner/invite/${d.invite_id}?code=${d.code}` });
    }
    case "food_invite_reply":
      return d.accepted
        ? mk(`${d.place} is coming to ${d.tournament}`, `${String(d.place)} accepted your invite`, [
            `<b>${esc(d.place)}</b> will set up a food stall at <b>${esc(d.tournament)}</b>. Their menu shows to players as soon as they open for orders.`,
          ], { label: "See food & drinks", href: `${site}/host/t/${d.tournament_id}?tab=food` })
        : mk(`${d.place} can't make it to ${d.tournament}`, `${String(d.place)} declined your invite`, [
            `<b>${esc(d.place)}</b> won't have a stall at <b>${esc(d.tournament)}</b>.${d.reason ? ` They said: “${esc(d.reason)}”` : ""}`,
          ], { label: "Invite someone else", href: `${site}/host/t/${d.tournament_id}?tab=food` });
    case "brand_invite": {
      const dates = d.ends_on && d.ends_on !== d.starts_on ? `${fmtDate(d.starts_on)} to ${fmtDate(d.ends_on)}` : fmtDate(d.starts_on);
      const crowd = Number(d.players) > 0 ? ` About ${esc(d.players)} players, plus their guests.` : "";
      return mk(`${d.tournament} would like ${d.brand} as a partner`, `A partnership invite for ${String(d.brand)}`, [
        `<b>${esc(d.host)}</b> would like <b>${esc(d.brand)}</b> as <b>${esc(d.tier)}</b> at <b>${esc(d.tournament)}</b>, ${esc(dates)}${d.venue ? ` at ${esc(d.venue)}` : ""}.${crowd}`,
        ...(d.ask ? [`Their note: “${esc(d.ask)}”`] : []),
        "Open the invite to say yes with your logo and what you'd like to offer, or to decline. No account needed.",
      ], { label: "See the invite", href: `${site}/brand/invite/${d.invite_id}?code=${d.code}` });
    }
    case "brand_invite_reply":
      return d.accepted
        ? mk(`${d.brand} is partnering with ${d.tournament}`, `${String(d.brand)} said yes`, [
            `<b>${esc(d.brand)}</b> accepted your invite for <b>${esc(d.tournament)}</b>. Their logo now shows on the event page.`,
            ...(d.offer ? [`What they offered: “${esc(d.offer)}”`] : []),
          ], { label: "See brands & sponsors", href: `${site}/host/t/${d.tournament_id}?tab=brands` })
        : mk(`${d.brand} declined ${d.tournament}`, `${String(d.brand)} declined your invite`, [
            `<b>${esc(d.brand)}</b> won't partner with <b>${esc(d.tournament)}</b> this time.${d.reason ? ` They said: “${esc(d.reason)}”` : ""}`,
          ], { label: "Invite another brand", href: `${site}/host/t/${d.tournament_id}?tab=brands` });
    case "ladder_challenge":
      return mk(`${d.from_name} challenged you on the ${d.tournament} ladder`, `${String(d.from_name)} challenged you`, [
        `<b>${esc(d.from_name)}</b> has challenged you on the <b>${esc(d.tournament)}</b> ladder.`,
        `Reply within <b>${esc(d.days)} days</b>. If you decline or don't reply, you drop one place. Accept, play the match, and either of you can report the score.`,
      ], { label: "Reply to the challenge", href: `${site}/tournaments/${d.tournament_id}?tab=standings` });
    default:
      throw new Error(`unknown email template: ${template}`);
  }
}
