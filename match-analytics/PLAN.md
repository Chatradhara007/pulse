# Match analytics: architecture and training plan

30 December 2026. Nothing in this plan is built until it is approved, except where it says "exists".

## 1. Where we really are

Tested on two professional matches (2022 Barcelona finals, women's and men's). Each was tested with a shot model trained only on the other. Rerun on 30 December 2026.

| Shot test | Women's final | Men's final |
|---|---|---|
| Shots labelled | 461 | 471 |
| Found | 92.8% | 95.3% |
| Detections that were real shots | 88.2% | 92.0% |
| Right player, of the shots found | 92.8% | 94.2% |
| Right type, of the shots found, four main types | 87.3% | 82.5% |
| **Found, right player and right type, four main types** | **76.9%** | **75.2%** |
| **The same, counting every labelled shot** | **70.9%** | **69.6%** |

The bold rows are the strict ones: about 3 in 4 main-type shots are completely right.

Limits of this test:

- Both matches are from one arena with one camera position. No accuracy is known for our own courts.
- The labels do not say who hit the ball. "Right player" is compared with the player whose wrist was closest to the labelled ball, not with a person's answer.
- Ball: 94% found on 922 frames from four parts of the women's final. An earlier, larger test on that match gave a lower score (F1 0.834). On amateur clips the ball was seen in only 7-49% of frames.
- Point winner from video alone: 23 of 33. The sample report uses the scoreboard instead.
- Distance and speed were never compared with a tape measure or another device.
- Ratings and advice are draft rules. No coach has reviewed them.

## 2. Architecture

```
Fixed camera, one per court          Scorer's taps (who won each point)
        |                                        |
        v                                        |
1 Match file + court calibration                 |
        |                                        |
        v                                        |
2 See:   people | body joints | ball             |
        |                                        |
        v                                        |
3 Follow: the same four players all match        |
        |                                        |
        v                                        |
4 Shots: when, who, which type                   |
        |                                        |
        v                                        v
5 Points: rallies, winners, errors  <------------+
        |
        v
6 Measure: movement, positions, shot map, partner play
        |
        v
7 Judge: mistakes, match rating, overall rating
        |
        v
8 Deliver: report, best plays, mistakes video, proof page
        |
        v
9 Corrections by people ----> training data ----> back to 2 and 4
```

Each stage saves its output to a file, so any number can be traced back to the frames it came from.

## 3. Which feature needs what

| Feature you asked for | How it works | Training? | Status |
|---|---|---|---|
| Follow each player all match | Position and outfit colours, no face recognition | No | Exists, 95-100% on the two finals |
| Player finds their own report | Four photos, the player taps "this is me" | No | Not built |
| Distance, speed, heatmap, net time | Foot position on the calibrated court | No, needs a tape-measure check | Exists, unchecked |
| Ball | Heatmap model over three frames, with a closer look at the far half | **Yes** | Exists, weak off the pro court |
| Forehand, backhand, overhead, serve | Model over joints and ball | **Yes** | Exists, one arena only |
| Bandeja, vibora, lob, drop shot, off the glass | Same model, more types | **Yes** | Not built |
| Shot direction and depth | Ball bounce model | **Yes** | Not built |
| Winners and errors | Scorer's taps plus the last shot | No, if every point is tapped | Exists, taps not linked |
| Mistakes in position and teamwork | Coach's rules on measured positions | No, needs a coach | Draft |
| Mistakes in technique | Model trained on a coach's marks | **Yes**, last | Not built |
| Match rating | Coach-weighted formula, fitted to coach scores | Light fitting | Draft |
| Overall rating | Match ratings combined over time, newer matches count more | No | Not built |
| Best plays and mistakes videos | Cut and drawn from the measured moments | No | Exists |

## 4. The models

| Model | Input | Output | Start from | First batch of our data |
|---|---|---|---|---|
| Ball | 3 frames | Ball position, or "not visible" | Our current model | 3,000-5,000 frames, 5+ matches |
| Shots | About 3 s of joints and ball | Hit moment and type | Our current model | About 2,000 shots, 5-10 matches |
| Players | 1 frame | People on court | Ready-made model | Only if it fails: 500-1,000 frames |
| Bounce | About 1 s of ball path | Bounce on floor, glass or net | New | About 1,500 bounces |
| Extra shot types | As for shots | Bandeja, vibora, lob and others | Trained shot model | 200-300 of each |
| Technique | Joints around the hit | Coach's marks, such as "late contact" | Trained shot model | Decided with the coach |

The amounts are estimates. After each batch a learning curve (accuracy with 25%, 50% and 100% of the data) shows whether more footage helps.

Public data: PadelTracker100, 937 labelled shots and 57,224 frames with a visible ball. CC BY 4.0, credit required.

## 5. Training data

1. Record full matches from the final camera position: 1080p or better, 60 fps, no graphics, every point tapped, written consent from the players.
2. The current model marks the ball and shots.
3. A person corrects the marks. Shots marked by two people on a sample, to learn how often people themselves disagree.
4. Whole matches are divided, never single frames:
   - **Train**: most matches.
   - **Tune**: one or two matches, to choose settings.
   - **Locked test**: at least two matches, one from a court and players never seen in training.
5. The 10 minutes that confuse the model most are chosen for the next round of correction.

## 6. How you can tell nothing is faked

1. **Locked test.** Test labels are made by a person on your side. Predictions are saved first, with date and file fingerprint, and the labels are opened afterwards.
2. **You run it.** One command rebuilds every accuracy number from the video, the model and the labels. It works without me.
3. **Strict numbers first.** The "completely right" figure is always shown, with the sample size and everything left out.
4. **Proof for shots.** Every shot number opens its video moments. This exists. Movement numbers get the same.
5. **Estimates are labelled.** A weak number is still shown, marked "estimate". A stage that did not run says so and is never filled in.
6. **Failures are kept.** Every training run goes into a log, including the bad ones.
7. **Sabotage test.** An empty court or a video that is not padel must give no players, no shots and no rating.

## 7. Steps and gates

A step is finished only when its gate is passed on the locked test. The targets are proposals for you to agree.

| Step | Work | Gate | Needs from you |
|---|---|---|---|
| 0 | Remove all comments from the code; one-command accuracy check; run log; sabotage test | Same results as section 1 after the clean-up | Approval |
| 1 | Test one real match with no training | An honest starting figure | One match video |
| 2 | Ball correction page; retrain the ball | Found 90%, right when it says so 95% | 5+ matches, someone to correct |
| 3 | Training from shot corrections; retrain shots | Completely right: 85% of main types | The same matches |
| 4 | Link the scorer's taps | Right winner or error on 95% of points | Every point tapped |
| 5 | Movement check | Distance within 10% of a measured course | 30 minutes on court with a tape |
| 6 | Mistakes and match rating | Coach agrees with 80% of mistakes shown; rating puts players in the coach's order | A padel coach |
| 7 | Overall rating, progress, "this is me" photos | Correct on made-up histories, then on real ones | Players with 3+ matches |
| 8 | Bounces, shot direction, extra shot types | 80% per type before it is shown as more than an estimate | More matches |
| 9 | Technique advice | Coach agrees with 80% | Coach's marks |

Steps 0 and 7 can be written without footage. Steps 2 and 3 can be prepared but not trained.

## 8. Computer and cost

- Training runs on this laptop (RTX 4060, 8 GB). The last ball training took about 2.8 hours: 20 rounds of 8-9 minutes on about 19,700 frames.
- Only 22 GB is free. An external drive is needed before collecting matches.
- The slow parts are recording and correcting. The first 100 corrections will be timed before anyone plans the rest.

## 9. Risks

| Risk | Answer |
|---|---|
| The far ball is too small | Closer look at the far half (exists), 4K, or a second camera |
| Near players leave the picture | Tilt the camera down, or a second camera at the other end |
| Partners in the same outfit | Position and side of court; doubtful moments shown as photos to confirm |
| Works on one court only | Locked test on an unseen court |
| Player detector licence (AGPL-3.0) | Buy a licence or switch to D-FINE (Apache-2.0), about half the speed |
| Footage used without permission | Train only on footage with written consent |

## 10. Decisions needed

1. Approve the plan and the gates in section 7.
2. Who makes the locked test labels?
3. Who is the coach?
4. One camera per court, or two?
