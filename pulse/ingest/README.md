# WS1 · Video ingestion

Upload/URL intake, probe and validate (ffprobe), normalise to constant frame rate, rally trimming, match metadata.

- **Writes:** `match_manifest.v1` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** FFmpeg runs in an isolated container with no secrets (V19). Reject below-spec video (V2).
