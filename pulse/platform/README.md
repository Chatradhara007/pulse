# WS9 · Platform

Job worker (polls vision_jobs), storage access, API glue to Supabase.

- **Writes:** `all` (see `/contracts`)
- **Settings:** `config/rating_config.yaml`, never inline numbers
- **Note:** Idempotent tasks keyed by (match_id, stage, version).
