# Roles and permissions

Three roles: **Player**, **Host**, **Admin**. Plus **Public** — anyone not signed
in — which is a role whether or not you design it as one.

`app/roles.html` is the visual reference. This document is the contract.

---

## The rule everything else hangs off

> **A rating is computed from the match record. It is never a stored, editable value.**

No role can set a rating by hand. There is no such control, no such API endpoint,
and no such column in the database. Not for Admin either.

This is not a security measure — it is the product. PULSE is worth something
because the number is a measurement rather than somebody's judgement. The moment
one person can nudge a rating, every rating becomes a claim that a person made,
and a competitor only has to ask "who decides?" once.

Admin power is therefore over **the data**:

| Admin can | Which causes |
|---|---|
| Merge two player records | Both histories combine, ratings recompute |
| Void a match that never happened | It leaves the record, ratings recompute |
| Correct a mistyped scoreline | Ratings recompute |
| Mark an event recognised or not | It enters or leaves the rating set |

Every one of those is a correction to what happened, logged with a reason. The
engine then recalculates. If a player disputes their rating, the answer is always
"here is the match record it came from" — never "an administrator set it".

---

## Permission matrix

| | Public | Player | Host | Admin |
|---|:---:|:---:|:---:|:---:|
| View any player's rating, range, seedable flag | ✓ | ✓ | ✓ | ✓ |
| View own full match history | — | ✓ | ✓ | ✓ |
| View any player's match-by-match history (scores, partners, videos) | ✓ | ✓ | ✓ | ✓ |
| View player contact details | — | — | own entrants | ✓ |
| Create and run an event | — | — | ✓ | ✓ |
| Enter and edit scores in own **draft** event | — | — | ✓ | ✓ |
| Edit scores after submission | — | — | — | ✓ (logged) |
| See another host's events | — | — | — | ✓ |
| Decide whether an event counts toward ratings | — | — | **—** | ✓ |
| Merge duplicate players | — | — | — | ✓ |
| Void a match | — | — | — | ✓ |
| Grant or revoke Host access | — | — | — | ✓ |
| Add a **Scorer** (Gmail) to their own event | — | — | ✓ | ✓ |
| Score assigned matches while the event is live (Scorer) | — | — | ✓ | ✓ |
| Publish / withdraw a draw, add walk-in teams, replace players, cancel or reschedule own event | — | — | ✓ | ✓ |
| Trigger a recompute | — | — | — | ✓ |
| **Set a rating directly** | **—** | **—** | **—** | **—** |

---

## Public is a deliberate role, not an oversight

Ratings are readable without an account. A rating behind a login is not universal —
it is a club membership card, which is the thing PULSE is not.

What Public sees: name, city, rating, range, seedable flag, how much play sits
behind it, and every player's full match history (scores, partners, opponents,
video links) — the CricHeroes model, decided 2026-09-30. Contact details (phone,
email) are never public: only the player, the host of an event they entered, and
the admin can see them.

If you later decide to gate this, understand what it costs: the reason an organiser
in another city will take a PULSE number seriously is that they can look it up
themselves.

---

## Host is the trust boundary

Hosts enter results. Results move ratings. So a host who can both run an event and
decide that it counts has everything needed to inflate their own players.

**Split those two powers.** A host runs the event and submits results. Whether the
event is *recognised* — whether it feeds the engine — is an Admin decision, or
automatic once a host has earned a standing.

Two further rules follow:

- **Submission is a one-way door.** Once results are submitted, a host cannot edit
  them. Corrections go through Admin, and they are logged. Without this, a host can
  quietly adjust a result after seeing its effect.
- **Hosts see public ratings only.** For seeding they need the same numbers a player
  sees. They never need write access to a rating, and giving them read access to
  private data creates an obligation you do not want.

A host who marks an event "social" — not for ratings — should be able to. The
asymmetry is the point: a host can always *exclude* their event, never *include* it.

---

## Player is mostly a read role

The one thing a player can change is their own profile details. They cannot change
results, dispute a rating in-app, or hide it.

**Provisional handling matters more than it looks.** Do not show a player a
confident-looking number built on three matches. Below the seedable threshold, show
the range prominently and label it provisional — the screens do this — or show
progress instead of a number. A player who sees a precise rating they believe is
wrong tells everyone the system is broken, and gets to be right.

---

## Naming

Call the third role **Admin** in the code, the database, the UI and the logs. "God"
is a fine word between the two of you and a bad word in a screenshot, an error
message, or a customer conversation. Names leak.

---

## What to build first

Roles are cheap to add and expensive to retrofit, because permission checks end up
scattered through the code rather than centralised.

1. **A single authorisation function.** `can(user, action, resource)`, called
   everywhere. Not inline `if (user.role === 'admin')` checks — those are how a
   permission gets missed on one endpoint.
2. **Player identity before anything else.** Stable IDs, and the merge tool.
   See spec §2.2; this is still the most likely thing to break the project.
3. **The audit log, from the first admin action.** Retrofitting an audit trail
   means the earliest corrections — the ones made while you were still learning
   the system — are the ones with no explanation attached.
4. Player screen, then Host, then Admin. Admin can be a spreadsheet for longer than
   feels comfortable; the Player screen is what makes a rating feel real.

---

## Scorer (added 2026-10-02)

A volunteer or referee a host lets score their event, by Gmail. A scorer can only change scores
of the matches they were assigned, the matches on the courts they were given (they move on to the
next match on that court by themselves), or every match still to be played if the host chose that,
**only while the event is live**, and **only until that match finishes**: once a match is final
(finished, walkover, retirement, not played) only the host or admin can reopen or correct it. All
scorer access is removed when the host submits results. They can't create or delete
matches, see contact details, record walkovers, or submit. Every tap is logged with who made it
(`score_events`), so a disputed score can be traced.

## When ratings change

Only **finished** matches of **recognised** tournaments are rated; a live score never moves a rating.
Once a match counts, any later change to it (score correction, reopen, walkover, replaced player,
deletion) automatically queues a full recompute.
