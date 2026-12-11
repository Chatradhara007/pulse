# PadelTracker100 tools

Public padel dataset used to train and test the first ball, player and shot models
before our own footage is labelled (build plan §8, week 1–3 tasks).

**Credit (required, CC BY 4.0):** PadelTracker100, R. Bada-Nerín, P. Rodríguez-González,
D. Kreibel, V. Teodoro et al., *Data in Brief* (2026), doi:10.1016/j.dib.2026.112546,
data on Zenodo. Credit the authors anywhere results trained on it are shown.

Contents: two 2022 World Padel Tour Barcelona finals (women's `FinalF`, men's `FinalM`),
1920x1080 at 30 fps, one broadcast camera high behind a baseline. Labels in COCO JSON:
ball positions plus wall, serve and shot events (`*_ball.json`), 17-keypoint player poses
(`*_pose.json`), and a per-frame shot label (`*_shots.csv`).

Keep the dataset outside the repo (7 GB). Then, from the repo root:

```bash
python tools/padeltracker/inspect_labels.py  C:\path\to\padel-data-labels\labels
python tools/padeltracker/convert.py         C:\path\to\padel-data-labels\labels  C:\path\to\pulse-data\padeltracker
```

`convert.py` writes one folder per match with `ball_track.csv` (ball_track.v1),
`event_log.csv` (event_log.v1), `shot_segments.csv` and `player_detections.csv`, plus
`split.json`: the men's final trains and the women's final tests, split by whole match
(vulnerability V15). With `pydantic` installed it also checks every row against the
contracts. Court positions in metres stay empty until the broadcast camera is calibrated
with `vision/pulse_vision/calibrate.py`.
