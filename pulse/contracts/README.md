# Data contracts v1

Every stage of the video pipeline reads only the stored output of the stage before
it, in these shapes. Frozen on Fri 4 Dec 2026.

| Contract | Producer → consumer | Format | Model |
| --- | --- | --- | --- |
| `match_manifest.v1` | ingest → all | JSON | `ingest.MatchManifest` |
| `court_calibration.v1` | geometry → tracking, events | JSON + `tournament_courts.calibration` | `ingest.CourtCalibration` |
| `rally_sync.v1` | score log → events, metrics | Parquet | `tracks.RallySyncRow` |
| `player_track.v1` | perception → events, metrics | Parquet | `tracks.PlayerTrackRow` |
| `ball_track.v1` | perception → events | Parquet | `tracks.BallTrackRow` |
| `event_log.v1` | events → shots, metrics | Parquet | `tracks.EventLogRow` |
| `shot_record.v1` | shots → metrics | Parquet | `tracks.ShotRecordRow` |
| `player_match_stats.v1` | metrics → API, app | Postgres JSON | `metrics.PlayerMatchStats` |

Rules:

- Unknown fields are rejected (`extra="forbid"`), so typos fail loudly.
- Every file carries a `Stamp` (code, model and config versions). Parquet files store it
  in key-value metadata under `pulse.stamp`; column order comes from `tracks.columns()`.
- A change needs approval from both producer and consumer owners, plus a version bump
  (`v2`) or an additive `v1.1` (new optional field only).
- Each contract has a sample in `testdata/fixtures/`. Build against the sample until a
  real producer exists.

Tests: `python -m pytest contracts/tests -q`
