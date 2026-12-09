# WS4, WS5 · Ball and player tracking

Player detection + ByteTrack + Re-ID (persistent P1-P4, never by side), ball tracking (TrackNet + EKF), pose in hit windows.

- **Writes:** `player_track.v1, ball_track.v1` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** Training augmentation, contrast normalisation and the background-subtracted ball channel live here (V1).
