# WS7 · Shot classifier

Family-level classes first (serve, groundstroke, lob, volley, overhead, off-wall), fine classes later.

- **Writes:** `shot_record.v1` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** Train on PadelTracker100 + own clips; split by whole match and venue (V15).
