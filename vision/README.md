# PULSE Vision: player tracking from a court camera (phase 1)

Turns a match video from a fixed court camera into movement analysis keyed to the
PULSE match: distance covered, time at the net / mid-court / back, heatmaps,
how each pair stands, rallies, and when the teams changed ends.

Ball tracking and shot types are phase 2 (they need labelled ball data). This
phase uses your **YOLO11m (COCO + CrowdHuman)** person detector as it is.

## How it works

```
video ──► detect.py ──► detections.jsonl ──► analyze.py ──► analysis.json ──► upload.py ──► PULSE match page
          (YOLO11m,       (every person box,     (court filter, 4 player     (+ positions.csv,
           10 fps)         shirt colour)          slots, ends, stats)          heatmaps.png)
                  calibrate.py ──► court.json  (once per camera position)
```

1. **Calibration** (once per camera). Click 4 or more court points in one frame, such as
   the centre-line T's and where the net meets the walls. A homography then maps any
   floor pixel to metres. The tool prints the error per point, so a wrong click shows up.
2. **Detection.** YOLO finds every person. Only `detect.py` is slow, and its output is
   saved, so analysis settings can be changed and re-run in seconds.
3. **Keeping only the players.** A person counts when their feet are on the court.
   - Spectators behind the side glass sit outside the walls, and the crowd behind
     the far glass is beyond the back wall, so both are ignored.
   - Broadcast overlays (scoreboard, logos) are ignored areas. `--preset deccan`
     sets them for the Deccan stream.
   - Two players per end are followed frame to frame, with a running-speed limit.
4. **Who is who.**
   - Teams change ends during a match, and their shirt colours show when they do.
     You can also pass the change times yourself.
   - Padel players keep their side, so a player is (team, left/right side).
5. **Numbers.**
   - Positions are smoothed. Far players are only a few pixels tall, and the
     detector's wobble would otherwise count as running.
   - Distance, zones, heatmaps, partner spacing.
   - Rallies are estimated from how fast the players move (running vs walking).

## Install (on the computer with the GPU)

```bash
cd vision
python -m venv .venv && .venv\Scripts\activate        # Windows (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
```

## Match reports for the website (the normal way)

Filming, file names and calibration: [docs/CAPTURE_GUIDE.md](../docs/CAPTURE_GUIDE.md). The host asks
for a report on the match page; this worker makes it.

```bash
set SUPABASE_URL=https://<project>.supabase.co
set SUPABASE_SERVICE_ROLE_KEY=...            # secret: only on this computer, never in git
set PULSE_MEDIA=E:\pulse-media
python -m pulse_vision.worker --model yolo11m.pt --device 0
```

It finds the players, measures movement, places every scored point on the video (`sync.py`), cuts one
clip per point if all four players agreed (`clips.py`) and publishes. Detections are kept in
`PULSE_MEDIA/work/<match id>`, so a second run is quick. Thresholds are in `config/rating_config.yaml`.
Use the stock `yolo11m.pt`, not `yolo11mtrained.pt`, which finds fewer players.

`python vision/tests/local_demo.py setup <folder>` puts a simulated filmed match on the **local** site.

## Run the steps by hand

```bash
# 1. calibrate this camera (a window opens; follow the prompts at the bottom)
python -m pulse_vision.calibrate match.mp4 --out court1.json --at 60 --preset deccan

# 2. detect people (GPU: --device 0; Mac: --device mps; slow on CPU)
python -m pulse_vision.detect match.mp4 --model yolo11m.pt --out work/detections.jsonl --device 0

# 3. analyse (names optional; see players.json below)
python -m pulse_vision.analyze work/detections.jsonl --calibration court1.json --out work/analysis \
    --match-id <PULSE match id> --players players.json --near-team A

# 4. check by eye: the video with the court lines and a live minimap
python -m pulse_vision.report match.mp4 --analysis work/analysis --calibration court1.json --out work/check.mp4

# 5. send it to PULSE (after running supabase/migrations/20261014000100_match_analysis.sql)
python -m pulse_vision.upload work/analysis/analysis.json --match-id <PULSE match id> --video-url https://...
```

`players.json`:
```json
{"A": {"name": "Mudhol Hounds", "left": "Atif Hyder", "right": "Raunaq Muradia"},
 "B": {"name": "Rally Tigers",  "left": "Rishabh Kishore", "right": "Rahat Achanta"}}
```
Team **A** is the team at the near end (nearest the camera) when the video starts.
`left`/`right` is the side each player plays, from their own view facing the net.

If both teams wear similar shirts, the change of ends can't be read from colour
(`ends_confidence` near 0 in the output). Pass the times instead:
`--switches 612 1490 2210` (seconds into the video).

## What's tested

- **Calibration:** checked on a real Deccan broadcast frame (`examples/deccan_court_demo_check.png`).
- **Spectator filter:** checked on the same frame with hand-placed person boxes. The four
  players are kept and the spectators are ignored (`examples/filter_demo.png`).
- **End to end:** run on a simulated 5-minute match (`tests/test_pipeline.py`). It has noisy,
  partly missed detections, spectators by the glass, and a change of ends at 150 s.
  The run finds the change at exactly 150 s from shirt colours, gets each player's
  distance within 20%, and finds 12 of 12 rallies. Sample output is in `examples/simulated/output/`.
- **Database:** the upload function and its access rules have database tests
  (`supabase/tests/database/14_match_analysis.test.sql`).
- **Website chain:** consent, report, clips and deletion run end to end on the local site with simulated
  footage (`web/e2e/match-report.spec.ts`).
- **Not yet run on a real match we filmed.** Clip timing, distances and calibration are unproven until then.

## Accuracy notes for this camera

- **Far players** are small, so their positions are about ±0.3–0.5 m. Near players are much
  better. A second camera at the other end would even this out.
- **Near baseline** is off-screen. Near players deep in the back corners are partly cut off.
  Those frames are flagged and slightly less exact.
- **Glass reflections** can make ghost detections. They fall outside the court and are ignored.
- **Rally times** are estimates (±1–2 s at each end). The PULSE score log can confirm the count.

## Licensing (read before selling this)

- **YOLO11 (Ultralytics):** AGPL-3.0, and that applies to weights trained from it. For a
  closed commercial service you would generally need an Ultralytics Enterprise licence,
  or a detector under a permissive licence (YOLOX, RTMDet, RT-DETR; Apache-2.0).
  `detector.py` is the only file that touches the detector, so swapping it is contained.
- **Everything else here** uses OpenCV, NumPy, SciPy and Matplotlib (permissive licences).
- This is not legal advice. Check it with a lawyer before launch.

### Detector comparison (25 Dec 2026)

120 frames spread over one hand-labelled pro match (PadelTracker100, `2022_BCN_FinalF_1`), laptop RTX GPU:

| Detector | Licence | Input, confidence | Players found | All four found | Extra boxes near court, per frame | Frames/s |
|---|---|---|---|---|---|---|
| `yolo11m.pt` | AGPL-3.0 | 1280, 0.25 | 100% | 100% | 1.9 | 26 |
| `ustc-community/dfine-large-obj2coco-e25` | Apache-2.0 | 960, 0.55 | 99.8% | 99.2% | 1.3 | 13 |
| `PekingU/rtdetr_v2_r50vd` | Apache-2.0 | 960, 0.25 | 89.8% | 64.2% | 12.1 | 14 |
| `PekingU/rtdetr_r50vd_coco_o365` | Apache-2.0 | 960, 0.25 | 78.8% | 29.2% | 8.8 | not measured alone |

"Found" = overlap of 0.3 or more with the label. At the stricter 0.5 used by the 98% gate, YOLO11m gets
96.9% and D-FINE less (95.4% at confidence 0.25), mostly because the labels draw the box differently. One broadcast match only:
repeat this on our own footage before choosing. To use D-FINE:
`python -m pulse_vision.worker --model ustc-community/dfine-large-obj2coco-e25 --device 0` (needs `pip install transformers`).

## Phase 2 (next)

- **Ball:** label ball positions in about 3–5k frames of your own footage with CVAT, then
  train a TrackNet-style model, with bounce and wall-rebound detection.
- **Shots:** pose (RTMPose) plus the ball path, feeding a small classifier for volley,
  bandeja, víbora, smash and lob.
- **Score overlay:** read the broadcast scoreboard (OCR) to timestamp every point automatically.
