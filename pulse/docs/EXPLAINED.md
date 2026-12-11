# How PULSE works

*A plain-language explanation of the Padel Universal Level & Skill Evaluation.*

No maths background needed. If you want the equations, see `DESIGN.md`. If you're
building the system, see `ENGINEERING_SPEC.md`.

---

## The one-sentence version

PULSE looks at how many **games** you won against opponents of known strength, works out
whether that was better or worse than expected, and adjusts your number accordingly —
repeating this across every match ever played until all the numbers agree with each
other.

---

## What the number means

PULSE runs from **1.00 to 10.00**, carried to two decimals.

The scale has a precise meaning, which most rating systems can't claim:

> **A 1.00 gap between two pairs means the stronger pair should win 65% of the games.**

Not 65% of matches — 65% of *games*. That definition is what the whole system is built
around. It lets you convert any rating gap into a concrete expectation:

| Rating gap between pairs | Stronger pair wins this share of games |
|---|---|
| 0.0 | 50% — a coin flip |
| 0.5 | 58% |
| 1.0 | 65% |
| 1.5 | 72% |
| 2.0 | 78% |
| 3.0 | 87% |

So when a conductor sees two pairs rated 6.2 and 5.2, they know immediately: that's a
1.0 gap, expect roughly a 6-3, 6-3 kind of afternoon. Not a blowout, not a thriller.

The broad bands — Beginner, Intermediate, Advanced, Elite — are just labels painted on
top for readability. They never feed back into the calculation.

---

## The four ideas that make it work

### Idea 1: Count games, not wins

Most rating systems only know who won. PULSE counts every game.

Consider two results:

- Priya's pair beats Anjali's pair **6-4, 7-5**
- Priya's pair beats Anjali's pair **6-0, 6-1**

A win/loss system records these identically. They are obviously not the same match.
The first says the pairs are close; the second says they're a level apart. PULSE reads
both, because it works from the game count: 13-9 in the first case, 12-1 in the second.

**Why this works better in padel than in tennis.** In tennis, the serve dominates. A
6-4 set can hide a match where one player was barely better — they just held serve and
broke once. The scoreline exaggerates the gap. Padel serves underarm, from below the
waist, and the ball can come back off the wall, so serving is barely an advantage. In
padel, games won is a genuinely clean measure of who played better.

This is why PULSE isn't just "UTR for padel." The core signal is actually *cleaner* in
our sport than in tennis. That's an advantage, not a compromise.

### Idea 2: A pair is only as strong as its weaker half — almost

Here's where padel forces a real departure from tennis thinking.

In padel the court is small, the walls keep rallies alive, and any decent pair will
work out within three games who the weaker player is and then hit almost everything at
them. The weaker partner gets targeted relentlessly.

So a pair's strength is **not** the average of the two players. PULSE calculates it as
the average, then subtracts a penalty for how lopsided the pair is:

> **Pair strength = the average of the two, minus a penalty for the gap between them.**

Worked example — three pairs, all averaging exactly 6.00:

| The pair | Simple average | PULSE pair rating | Penalty |
|---|---|---|---|
| 6.0 and 6.0 | 6.00 | **5.99** | 0.01 |
| 6.5 and 5.5 | 6.00 | **5.85** | 0.15 |
| 7.5 and 4.5 | 6.00 | **5.55** | 0.45 |
| 8.0 and 4.0 | 6.00 | **5.40** | 0.60 |

Put the balanced 6.0/6.0 pair against the lopsided 7.5/4.5 pair — identical averages —
and PULSE predicts the balanced pair wins **57% of games**. Any experienced padel player
would tell you the same thing. The system has simply learned it from the scorelines.

This single idea is what makes PULSE padel-native rather than a tennis system with the
labels changed.

### Idea 3: The weaker partner earns — or loses — more

If two players win together, how much credit does each get?

PULSE doesn't split it evenly, and it doesn't use a hand-written rule either. The answer
falls straight out of Idea 2: if the weaker partner drives more of the pair's strength,
then the result tells you more about them.

> **The weaker partner absorbs about 65% of the adjustment; the stronger about 35%.**
> Roughly a 1.9-to-1 split.

This is what stops the obvious cheat. Suppose a 7.5 player enters with a 3.0-rated
friend to inflate that friend's rating. Two things happen automatically:

1. PULSE already **expected** the 7.5 to carry the pair, so winning isn't a surprise and
   barely moves anything.
2. Whatever movement there is goes mostly to the 3.0 player — but from a much lower
   expectation, so the gain is small and self-limiting.

No anti-cheating rule was written. The maths just doesn't reward it.

### Idea 4: Every match is recalculated, every time

This is the part that surprises people most, and it's the biggest departure from
familiar systems like chess Elo.

In Elo, each match nudges two numbers up or down and that's that — history is frozen.
PULSE does something different: **every time new results arrive, it recalculates every
player's rating from the complete history of every match ever played.**

Why bother? Because new information reaches backwards.

> In March, Rohan beats Karthik in a tight three-setter. Karthik is rated 5.0, so
> Rohan's rating settles around 5.1.
>
> Over the following months, Karthik enters four more tournaments and turns out to be
> much better than anyone realised — he's really a 6.4.
>
> That means Rohan's March win was far more impressive than it looked at the time.
> A frozen system never revisits it. PULSE does — it recalculates the whole history and
> lifts Rohan's rating too.

The practical effect is that PULSE extracts far more information from a small number of
matches. That matters enormously for us, because we only count recognised tournaments —
a player might log six matches a year. A system that couldn't learn backwards would
never produce a trustworthy rating from so few.

It also means every player gets a rating **history**, not just a current number. You
can see the trajectory.

---

## How a single match is processed

Take a concrete case. A 7.0/7.0 pair plays a 5.0/5.0 pair.

**Step 1 — Work out each pair's strength.** Both pairs are balanced, so almost no
imbalance penalty. Roughly 7.0 and 5.0.

**Step 2 — Convert the gap into an expectation.** A 2.0 gap means the stronger pair
should win about **78% of games** — something like 6-2, 6-1.

**Step 3 — Compare with what actually happened.**

| Actual result | Games won | Share | Surprise |
|---|---|---|---|
| 6-2, 6-4 | 12 of 18 | 67% | **−11%** — won, but by less than expected |
| 6-4, 7-5 | 12 of 22 | 55% | **−23%** — a serious under-performance |
| 4-6, 2-6 | 6 of 18 | 33% | **−44%** — a big upset |

**Step 4 — Move the ratings by the size of the surprise.** Notice the first row: the
favourites *won* and their rating still goes **down**, because they were expected to
win more comfortably. Winning is not automatically good for your rating. Winning by
less than expected is evidence you're not as strong as your number says.

That is exactly the behaviour a tournament conductor wants — it means a rating reflects
how well you play, not how often you enter.

**Step 5 — Split the movement between partners** using the 65/35 rule from Idea 3.

Then repeat across every match in the database, over and over, until every rating is
consistent with every result at once. That's the algorithm.

---

## Confidence: the second number

Every rating comes with an uncertainty — you'll see it as **6.42 ± 0.58**.

This is not decoration. It's the difference between "we're confident this player is a
6.42" and "6.42 is our best guess but we've barely seen them play."

Uncertainty shrinks as a player logs more matches against more opponents, and it grows
back if they stop playing — because a rating from eighteen months ago shouldn't be
treated as gospel.

We surface it as a simple flag rather than a number: **seedable** or **provisional**.
A conductor should never seed a draw off a rating built from three matches, and the
system tells them so plainly instead of hiding it.

On our test data, players marked seedable were meaningfully more accurate than those
marked provisional — the confidence flag is honest about itself.

---

## Two honest limitations

Every rating system has failure modes. The dangerous ones are the ones nobody
documents. Here are ours.

### Limitation 1: Players who never switch partners

In tournament padel you register as a fixed pair for the entire event. So within one
tournament, a player never plays with anyone else.

Now suppose Vikram and Suresh always enter together, tournament after tournament, and
never partner anyone else. Their pair consistently wins about 60% of games.

**Question: is Vikram a 7.0 and Suresh a 5.0? Or are they both 6.0?**

The answer is that *nobody can tell* — and that's not a flaw in our maths. There is no
information anywhere in the data that distinguishes those two possibilities. Every
match they've played is consistent with both. No algorithm, ours or anyone's, can
separate them.

What PULSE does is **detect this and say so**. Confounded players show up with a wide
uncertainty band and a distinctive statistical signature. For them, we show the *pair*
rating as the primary number, because that's what the data actually supports.

The cure is partner rotation. Mixed doubles events, Open draws, and any format where
people play with different partners all break the ambiguity. Worth encouraging.

### Limitation 2: Separate groups of players are not comparable

Ratings only mean something **relative to the players you've been measured against**.

If Beginner-category players only ever play other Beginners, and Advanced players only
play Advanced, you end up with two internally consistent scales that can't be compared
— a bit like two schools that each grade on a curve. A "top of the Beginner draw"
number and a "middle of the Advanced draw" number would be meaningless side by side.

What connects them: players who get **promoted** between categories carry their
identity with them, and **Open draws** mix everyone directly. Both create the links
that make one shared scale possible.

We monitor this continuously. Until the categories are properly linked, we publish
per-category ratings only. It's a real constraint and we'd rather state it than paper
over it.

---

## What tournament conductors get

The rating is the engine. These are the outputs that actually help run an event.

**Pair ratings.** The strength of a specific pair, not the average of two players.

**Match forecasts.** For any hypothetical matchup: expected share of games and a
projected scoreline.

**Draw health check.** Before publishing a draw, see how many first-round matches are
predicted blowouts, and which specific ones. Redraw before it becomes a bad afternoon
for four people.

**Two ways to build groups.**
- *Snake seeding* spreads the strong pairs evenly — the fairest path to qualification.
- *Banded grouping* puts similar-strength pairs together — every match is close.

On test data, banded grouping roughly doubled how competitive matches were and removed
every predicted blowout. It needs a plate draw so qualification stays meaningful, but
it makes for a better tournament *and* it teaches the system far more, since a 6-0, 6-0
tells us almost nothing.

**Sandbagging flags.** Players entering below the level they belong at. The test is
"you belong a category up," not "you're better than your peers" — so genuinely strong
players in a draw aren't penalised for being good. Flagged entries go to a human, never
an automatic rejection.

---

## Rating players who are already good

Padel in Telangana isn't starting from zero. Players already have a level; tournaments
have been running for a while. So the obvious question is: what number does everyone
get on day one?

The question carries an assumption worth correcting, because it's how most rating
systems work and it isn't how this one works.

### Starting numbers don't stick

In chess Elo, everyone begins at a fixed number and each result nudges it. Your
starting point follows you around for a long time. Seed a population badly and you
live with it.

PULSE recalculates every rating from the complete match history every time it runs
(Idea 4). Starting values are only where the calculation begins searching — they are
not preserved in the answer.

We tested this rather than assuming it. The engine was run normally, then run again
with every player's starting assumption deliberately scrambled to be wrong, and the two
sets of ratings compared.

| Matches played | Error, correct start | Error, wrong start | Cost of being wrong |
|---|---|---|---|
| 5–9 | 0.87 | 1.40 | 0.53 |
| 10–19 | 0.67 | 0.82 | 0.15 |
| 20–39 | 0.49 | 0.55 | **0.05** |
| 40+ | 0.46 | 0.47 | **0.004** |

The two sets of ratings agreed 99.2% of the time. Past roughly twenty matches,
deliberately sabotaging the starting assumption costs about five hundredths of a rating
point — noise.

> **The real question isn't what number we start people at. It's how quickly we can get
> real matches into the system.**

### The answer: use the tournaments that already happened

This is the biggest advantage we have, and why our position is far better than a
genuine cold start.

Our tournament partner has been running events for some time. Every one of those past
draws is usable data. Load 12–24 months of historical results and, on day one, a
regular competitor already has 20–40 matches in the system — which the table above says
is enough for a rating accurate to about half a point.

We aren't inventing ratings from nothing. We're recovering ratings that already exist,
buried in results nobody has analysed.

Three practical notes:

- **Order doesn't matter.** Load everything and calculate once. Because the system fits
  the whole history simultaneously, a 2024 match informs a 2026 rating and vice versa.
- **Incomplete old scorelines are still worth having.** If older records show only set
  scores rather than game counts, approximating (6-3 → six games to three) is far better
  than leaving the match out.
- **Matching up player names is the genuinely hard part** — not the mathematics. Old
  draws have name spellings, not player IDs, and the same person will appear several
  ways. Budget real time for this.

### "Current level" is handled automatically

A player who was genuinely a 4.5 two years ago and is a 6.5 today should show as a 6.5.
PULSE doesn't average a career.

The system estimates what each player was at each point in time, linked together so
ratings can move but not wildly. Recent matches dominate the current number, producing
a rising trajectory with today's rating reflecting today.

One setting controls how fast ratings are allowed to move. Padel in India is growing
quickly and players are improving quickly, so we should expect this to need a faster
setting than a mature market like Spain. Set it too slow and the system will lag
improving players by months.

### Players with genuinely no history

For a true first-timer, three signals point at a starting level, in descending order of
usefulness:

1. **Entry category.** Already fitted from real results — a first-time Advanced entrant
   starts near what Advanced actually means in our data.
2. **Seeding position in the draw.** Organisers seed using knowledge the system doesn't
   have. A first-timer seeded second is telling us something real.
3. **Who they entered with.** Pairing with a known strong player says something, though
   weakly.

All three affect only a new player's *first* rating. Within a few tournaments it stops
mattering.

### Two things we should not do

**Don't let players rate themselves.** Self-assessment correlates poorly with actual
level and is biased in both directions — improving players underrate themselves, and
people entering competitive draws overrate themselves. It also imports exactly the
subjectivity PULSE exists to remove.

**Don't hand-map existing club labels to numbers.** "Advanced" at one Hyderabad club and
"Advanced" at a Mumbai club are not the same level, and fixing a conversion between them
would bake that inconsistency into our scale permanently. Let the system work out what
each category actually means — on test data it recovered category levels of 2.7, 5.1 and
7.2 against true values of 3.0, 5.2 and 7.4 without being told anything.

### The risk to plan for

Historical draws are category-segregated, so the comparability problem described above
will be at its worst on day one. If two years of past results contain almost no
cross-category play, the backfill may produce three separate scales rather than one.
Check this immediately after loading, before anyone sees a number. If it comes back
split, an early Open draw stops being a nice-to-have and becomes the highest-priority
event on the calendar.

---

## What PULSE deliberately does *not* do

**It is not a ranking.** It doesn't reward turning up. You cannot climb PULSE by entering
more events — only by playing better than expected. Someone who plays four tournaments
a year and one who plays twenty are on the same scale.

**Tournament tier doesn't multiply anything.** A Masters win does not move your rating
more than a 250 win. It doesn't need to: bigger events contain stronger opponents, and
opponent strength is already the main input. Counting the tier separately would reward
attendance twice over.

If we want a season leaderboard for prestige and circuit narrative, that's a good idea
— but it's a **separate thing** with its own name. Rating answers *how good are you*.
Ranking answers *what have you achieved this season*. Mixing them is the most common
way systems like this fail.

**It has no opinion about age or gender.** The only inputs are games won and opponent
strength. Two players with the same rating should play a close match, whoever they are.

---

## Does it actually work?

Tested on a simulated circuit built to mirror our real format — three categories, group
stages, promotion between levels, occasional Open draws, and a third of players locked
to a single career partner. The engine was given the scorelines and asked to recover
skill levels it had never seen.

| What we checked | Result |
|---|---|
| Do the ratings match true skill? | 95% correlation |
| Is the ranking order right? | 95% correlation |
| How far off is a typical rating? | about half a PULSE point |
| Are the predictions calibrated? | matches predicted at 71% came in at 71% |
| Are the category levels recovered? | 2.7 / 5.1 / 7.2 against true 3.0 / 5.2 / 7.4 |
| Does it beat guessing? | 7.7% better than a no-information baseline |
| Does confidence mean anything? | seedable players ~30% more accurate |
| Does it catch confounded partners? | yes, with a clear statistical signature |

Calibration is the one to focus on. It means that when PULSE says a pair will win 71% of
games, they really do win about 71%. That's what makes the forecasts usable for
seeding, rather than just a number that sorts people.

**The caveat that matters:** these results come from simulated data. They prove the
engine is sound, not that it's accurate on real Telangana players. The real test is
loading actual tournament results, then showing the top 20 to conductors who know these
players and asking which entries look wrong. That conversation is worth more than any
statistic on this page.
