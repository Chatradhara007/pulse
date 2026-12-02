# Ball tracker (WS4)

TrackNet-style model: three consecutive frames in (512x288), one ball heatmap out.
Trained on PadelTracker100 (CC BY 4.0, Bada-Nerín et al., Data in Brief 2026): the
men's final trains, the women's final tests (split by whole match, V15).

```bash
python perception/ball/prepare.py  --video <FinalM.mp4> --labels <FinalM_ball.json> --out <data>/ball/train_M
python perception/ball/train.py    --data <data>/ball/train_M --out <data>/ball/run1
python perception/ball/evaluate.py --video <FinalF.mp4> --labels <FinalF_ball.json> --checkpoint <data>/ball/run1/best.pt --out <data>/eval/ball_F
```

Gate (build plan §16.1): F1 >= 0.85 within 5 px on the test match. Defaults fit an
8 GB GPU (batch 8, mixed precision). Next steps after the gate: an EKF to bridge
frames where the ball is hidden, then fine-tuning on our own court's footage.
