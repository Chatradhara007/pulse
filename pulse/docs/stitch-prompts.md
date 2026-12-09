# Stitch prompts for PULSE

Paste these into stitch.withgoogle.com, one screen at a time, in this order.

**What this is for:** designing the conductor-facing screens so you can put a realistic
mockup in front of tournament directors and get useful feedback. Stitch invents the
ratings it displays — they are placeholder data, not engine output. Do not screenshot
these and present them as real results.

**Order matters.** Run prompt 0 first. It establishes the design system, and Stitch
carries that context into later screens so they look like one product.

---

## 0. Design system

> Create a design system for a sports analytics product called PULSE (Padel Universal
> Level & Skill Evaluation). It is used by padel tournament organisers in India to seed
> draws and check match quality before publishing.
>
> Tone: precise, data-dense, trustworthy. Closer to a Bloomberg terminal or a stats
> site than a consumer fitness app. It should look like a measurement instrument, not
> a game.
>
> Deep navy as the primary colour, a teal accent for interactive elements, warm off-white
> background, generous white space around dense tables. A clean geometric sans-serif.
> Numbers must be tabular-figure so decimal points align down a column — this is
> non-negotiable, ratings are always shown to two decimals.
>
> Include a status treatment for two states: "seedable" (confident rating) and
> "provisional" (uncertain rating). Provisional must be visually obvious without being
> alarming.
>
> Desktop-first — organisers work on laptops when setting up a draw.

---

## 1. Player rating card

> Design a player detail screen for PULSE.
>
> A large rating number, 6.42, displayed to two decimal places, with "± 0.58" shown
> smaller beside it. Below it a "Seedable" badge.
>
> A line chart showing this player's rating history over the past two years, rising from
> about 4.8 to 6.42, with a shaded confidence band around the line that starts wide on
> the left and narrows toward the right.
>
> A row of stats: 34 matches, 7 different partners, first entered Intermediate.
>
> A section titled "Recent tournaments" listing four events with dates, the partner they
> played with, and how the rating moved after each — some up, some down. Show at least
> one where they won the event but the rating went down slightly, with a small note
> explaining they were expected to win more comfortably.
>
> No trophies, no streaks, no badges, no gamification. This is a measurement, not a
> score.

---

## 2. Draw health check — the most important screen

> Design a "Draw health check" screen for PULSE, used by a tournament organiser before
> publishing a draw.
>
> At the top, a summary strip: 24 matches, mean competitiveness 0.38, 6 flagged as
> lopsided, 2 involving provisional players.
>
> A toggle between two grouping modes: "Snake seeding" and "Banded". Show the numbers
> changing between them — banded should show mean competitiveness 0.72 and 0 lopsided.
>
> Below, six groups of four pairs each. Each pair shows two player names and the pair's
> rating to two decimals. Note the pair rating is NOT the average of the two players.
>
> A panel titled "Matches to reconsider" listing three specific matchups, each showing
> the two pairs, a predicted game share like "84% of games", and a projected scoreline
> like "6-1, 6-2". These should be visually flagged as a problem to fix, not an error.
>
> The organiser's main action is "Publish draw", with a secondary "Redraw".

---

## 3. Circuit health / admin

> Design an admin health dashboard for PULSE, a padel rating system.
>
> The most prominent element is a "Rating pool connectivity" panel. It shows whether all
> players form one comparable group. Show the healthy state: 1 connected component, 186
> of 186 players, and "35% of players have competed in more than one category". Include
> a short explanation that ratings are only comparable within a connected group.
>
> A second panel, "Weakly identified players", listing five players who always compete
> with the same partner. Each row shows their rating with a wide uncertainty, their
> partner's name, and a note that the data describes the pair rather than the individual.
> This is informational, not an error.
>
> A third panel, "Entry review", listing two players whose results suggest they belong
> in a higher category than they entered. Each has a "Review" action — never an automatic
> rejection.
>
> A "Last recalculated" timestamp and a "Recalculate ratings" button.

---

## 4. Leaderboard (build this last, deliberately)

> Design a player list screen for PULSE. Columns: player name, rating to two decimals,
> uncertainty, matches played, distinct partners, entry category, and a seedable or
> provisional status.
>
> Filters for category and for "seedable only".
>
> Important: this is a rating list, not a competition leaderboard. No rank medals, no
> position change arrows, no points totals, no season framing. Sorting by rating is
> just a convenience.

---

## Getting more out of it

**Use the DESIGN.md export.** Once prompt 0 gives you a look you like, export the
design system as DESIGN.md. That file can be re-imported into new Stitch projects or
handed to your developer as the styling reference, so the built app matches the mockup.

**Iterate conversationally.** Don't rewrite prompts from scratch. Say "make the
uncertainty less prominent" or "the provisional badge is too alarming" and let it adjust.

**Export and hand over.** Stitch outputs HTML + Tailwind. That's a design reference for
your developer, not a working app — it has no backend and no real ratings.

---

## What to actually watch for in the conductor session

Build screens 2 and 3 first, show them to two or three tournament directors, and pay
attention to these specifically:

- Do they understand the pair rating is not the average of two players? This is the
  concept most likely to confuse people, and if the UI doesn't teach it, the number
  looks like a bug.
- Does "provisional" read as useful caution, or as the system admitting it's broken?
  The framing matters a lot for trust.
- Do they reach for banded or snake grouping? Their instinct here tells you which to
  make the default.
- Does the connectivity panel mean anything to them, or is it engineer-facing only?

If they ask "can I just see the rankings" after seeing the draw health screen, that is
useful signal — it means the forecasting tools aren't yet carrying the value, and the
product will get pulled toward being a leaderboard.
