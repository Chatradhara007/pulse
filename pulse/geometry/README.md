# WS3 · Court geometry

Court keypoints, homography H, wall planes, drift checks. Today's manual calibration lives in vision/pulse_vision/calibrate.py and moves here.

- **Writes:** `court_calibration.v1` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** Fixed cameras: calibrate once per court; re-check every 500 frames.
