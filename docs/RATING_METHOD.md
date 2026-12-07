# Rating method: why PULSE uses this algorithm, and what changed on 7 Dec 2026

## The problem reported
Players who won more matches, with better scores, were rated below others. On the first
real event (Deccan Padel Cup 2.0: 85 matches, 77 players, three levels) a Beginner pair
that went 6-0 out-rated an Advanced finalist.

## What was actually wrong
Not the maths of the core model, but how the three levels were tied together.

Each level is a separate pool of players. Only a handful of players play in more than one
level, so the results alone cannot say how far Intermediate sits above Beginner. The old
prior put every level mean at the same place, so the fit placed them at the same place:

| Level | Fitted mean before | After |
|---|---|---|
| Beginner | 4.96 | 3.03 |
| Intermediate | 5.11 | 5.47 |
| Advanced | 4.82 | 5.98 |

Result: each level was centred on about 5, uncertainty was about ±1.9, and winning a
lot inside a weak level looked the same as winning a lot inside a strong one.

## Algorithms considered
| Family | Verdict |
|---|---|
| Elo (win/loss) | Clearly worst here: throws away the score. |
| Elo with margin of victory | Competitive, but order-dependent, no uncertainty, no partner credit, no drift. |
| Glicko / Glicko-2 | Adds uncertainty but is built for 1 v 1; Glicko-2 volatility can be gamed. |
| TrueSkill | Handles teams, but online approximation, fixed-order; measured worse here. |
| Playtomic-style (questionnaire start + reliability) | Same idea as Elo plus a self-assessed start; self-rating is biased. |
| **Bayesian Bradley-Terry over games with time drift (WHR family) = PULSE** | Best-supported family (Coulom 2008: better predictions than Elo, Glicko, TrueSkill); uses every game, partner credit, uncertainty, no order effects. **Kept.** |

So the algorithm stays. The fix is in its priors.

## What changed
1. **Ordered level anchors.** Level means start `level_spread` = 1.8 PULSE points apart
   and may only be pulled away by evidence (`category_prior_sd` 3.0 -> 1.0 logits).
2. **Entry category = highest level played** (was: first draw seen).
3. `ENGINE_VERSION` 1.1.0. Python reference and TypeScript port both changed; parity passes.

## Evidence (reproduce with `tools/rating_lab/`)
- **Simulation with the real Deccan structure and known true skills** (60 runs):
  correlation of rating with true skill 0.39-0.41 -> 0.86-0.88; RMS error 1.7 -> 0.9 points.
  Holds whether a "played up" player's true level is the higher or the lower one.
- **Held-out prediction on the real results** (5-fold, 20 repeats): all sensible methods
  are statistically indistinguishable on 85 matches (gaps under ~1.5 SE). Prediction on
  within-level games cannot show the fix; cross-level anchoring needs the simulation.
- Elo that ignores the score is clearly worse (0.81 vs about 0.64 log-loss per game).

## Limits (be honest in the UI and with hosts)
- The anchor spacing is a prior. It is overridden as cross-level play accumulates. Open
  draws and players moving between levels are what let the data set the spacing.
- Players who always play with the same partner get nearly identical ratings (not
  separable). Partner rotation fixes that.
- Everything is one day / one event so far; `tau` (drift) is untested on real data.

## After deploying
`npx supabase functions deploy rating-job`, then Admin -> Overview -> *Recompute ratings
now*, review the run, publish. Old runs keep their old numbers.
