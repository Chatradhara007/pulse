# WS6 · Event engine and attribution

Trigger state machine T1-T19, hit attribution, outcome rules, rally segmentation using rally_sync.v1 from the score log.

- **Writes:** `rally_sync.v1, event_log.v1` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** Attribution is the hard gate: every per-player stat depends on it.
