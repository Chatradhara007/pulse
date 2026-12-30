# Match analytics

One recording from a fixed camera in, four player reports out: movement, shots, partner play, rating, a best-plays
video and a "fix your game" video. Separate from the PULSE app.

## Run it

    python -m ma.run match.mp4 --calibration calibrations/court.json --points points.csv --out work/match1 \
        --ball <pulse-data>/ball/run1/best.pt --shots <pulse-data>/shots/shots.pt --model <path>/yolo11m.pt

- `points.csv` (`end_s,winner`): when each point ended and which pair won. Without it, winners and errors are guesses.
- A calibration needs 4 or more court points once per camera position (`ma/court.py`, `Calibration.save`).
- The slow part is saved as `seen.npz`, so a second run is quick.

## Parts

| File | Job |
|---|---|
| `perceive.py` | people, body joints and ball in every frame |
| `view.py` | where the camera hangs, what it misses, how far to tilt it. `python -m ma.view calibrations/court.json` |
| `looks.py`, `players.py` | the same four people all match, through changes of ends |
| `shots.py`, `tools/train_shots.py` | who hit, when, which shot |
| `analyse.py`, `rules.yaml` | rallies, movement, mistakes, rating. **Draft rules: a padel coach must review them** |
| `proof.py` | `proof.html`: opens the moments behind every shot number, and lets a person mark them right or wrong |
| `check.py` | those marks as measured accuracy: `python -m ma.check work/match1 checks.json` |
| `videos.py`, `run.py` | videos and report page |

Tests: `python -m pytest tests -q`

## Measured (26 Dec 2026)

Each match tested with a model trained only on the other one (PadelTracker100, 2022 Barcelona finals, first 11 minutes):

| | Women's final | Men's final |
|---|---|---|
| Shots found | 92.8% | 95.3% |
| Detections that were real shots | 88.2% | 92.0% |
| Right player | 92.8% | 94.2% |
| Right shot (forehand, backhand, overhead, serve) | 86.5% | 82.3% |

- Players followed 95-100% of the time. Checked by eye in 64 photos: one looked wrong.
- Point winner from video alone: 23 of 33 correct, so use the real score.
- Unfamiliar courts: tracking held on a purple indoor court; shot finding missed many shots, mostly by the far players.
- Distance and speed have not been compared with a measured reference.

## Wide camera on the near glass (27 Dec 2026)

Measured on four public preview pictures and on pro footage changed to look the same, not on a real match from such a camera.

- The view: 4.2 m high, 106 degrees wide. Feet are out of the picture in the last 2.3 m, the whole body in the last 1.2 m.
- Ball, women's final shrunk into the far half of that view: found 53.9% with one look, 93.3% with the closer look (right when it said so: 64.5%, 89.0%).
- Feet hidden on purpose, place taken from the hips: median error 0.15-0.19 m, 90% within 0.4-0.55 m (stuck at the picture's edge before: 0.8-1.5 m).
  With hips hidden too: median 0.23-0.31 m. Only the head visible: 0.24-0.61 m.
- A player whose whole body is out of the picture cannot be measured. Tilt the camera or add one at the other end.

## Known limits

- The camera must not move. There is no alarm for that yet.
- Strongly bent (fisheye) pictures are not corrected. The Levo-style view tested needs no correction (lines fit to about 6 cm).
- YOLO11 is AGPL-3.0. D-FINE (Apache-2.0) also works in `detector.py`, at about half the speed.
- Training data: PadelTracker100, CC BY 4.0, Bada-Nerin et al., Data in Brief 2026. Credit is required.
