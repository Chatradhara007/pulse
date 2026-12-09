# WS8 · Metrics

Tier 1-4 positional stats, box score, PPRI sub-features. Reads event_log and tracks only, never raw video.

- **Writes:** `player_match_stats.v1` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** Every formula has a hand-worked unit test.
