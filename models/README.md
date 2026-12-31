# Trained models

`ball_levo_court.pt` was also trained on a public YouTube recording: get the league's permission before commercial use.

Trained on PadelTracker100 (CC BY 4.0, Bada-Nerin et al., Data in Brief 2026: two 2022 World Padel Tour
Barcelona finals, one broadcast camera). Anyone sharing these models must credit that dataset.

| File | What it is | Measured |
|---|---|---|
| `ball/ball_M.pt` | Ball model (3-frame U-Net, 512x288), trained on the men's final only | Tested on the whole women's final, which it never saw: 79.97% of labelled frames within 5 px, 91.41% within 10 px, F1 0.834 at threshold 0.5 (`ball/ball_M_test_on_F.json`). Fires on 33.7% of frames with no labelled ball |
| `ball/ball_M_log.json` | Its training log, 20 epochs | |
| `ball/ball_F.pt` | Same model, trained on the women's final only, 12 epochs, resumed once after epoch 4 | Tested on the labelled part of the men's final (up to frame 21,408), which it never saw: 76.85% within 5 px, 86.9% within 10 px, F1 0.813 (`ball/ball_F_test_on_M.json`). Fires on 42.5% of frames with no labelled ball |
| `ball/ball_F_log.json` | Its training log | |
| `ball/ball_levo_court.pt` | `ball_M.pt` fine-tuned on one amateur club match (camera of `calibrations/cal_levo_day1.json`). **Use it only on that court**: never checked on another one | 192 random frames of the same court it was not trained on: moving ball found 98% (`ball_M`: 67%), false alarm with no ball in play 10% (`ball_M`: 86%). "Found" counts balls at least one model saw, so 98% is an upper limit. Labels were made automatically and the frames judged by an AI, not a person |
| `shots/shots.pt` | Shot model used by `match-analytics` | See `match-analytics/README.md` and `shots/train.log` |
| `shots/shots_Monly.pt`, `shots/shots_Fonly.pt` | Shot models trained on one match each, for honest testing on the other | `shots/train.log` |

These numbers are on professional broadcast video. On amateur club footage the ball was found in only 7–49% of
frames, so expect worse results on a new court until the model is trained on footage from it.

`ball_M.pt` and `ball_F.pt` were tested on different matches, so these numbers do not show which is better. Compare them on the same hand-checked clip of your own footage.

## Use them

    cd match-analytics
    python -m ma.run match.mp4 --calibration calibrations/court.json --points points.csv --out work/match1 \
        --ball ../models/ball/ball_M.pt --shots ../models/shots/shots.pt --model yolo11m.pt

`yolo11m.pt` is not here: Ultralytics downloads it on first use (AGPL-3.0).

## Train the ball model on your own footage

1. Label the ball in your video in COCO JSON, the same format as PadelTracker100: one `Ball` box per frame
   where the ball is visible (CVAT exports this). Frames without a box count as "no ball".
2. Cut the frames the model needs (about 1 GB per 20k labelled frames):

       python perception/ball/prepare.py --video my_match.mp4 --labels my_match_ball.json --out data/ball_mine

3. Train on the GPU. Start from our model instead of from zero:

       python perception/ball/train.py --data data/ball_mine --out runs/ball_mine --epochs 12 --workers 10 \
           --resume models/ball/ball_M.pt

   `--resume` continues the saved epoch count, so set `--epochs` above 20. On Windows set
   `PYTHONIOENCODING=utf-8` first.
4. Test it on a match it never saw, never on the one it trained on:

       python perception/ball/evaluate.py --video other_match.mp4 --labels other_match_ball.json \
           --checkpoint runs/ball_mine/best.pt --out runs/ball_mine/test

## Train the shot model

    cd match-analytics
    python tools/train_shots.py --data <data folder> --out <data folder>/shots/shots.pt

It needs the PadelTracker100 labels converted by `tools/padeltracker/convert.py`. See the docstring at the top of
`tools/train_shots.py`.
