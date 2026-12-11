"""Metrics output: player_match_stats.v1 (stored in Postgres, read by the API)."""
from __future__ import annotations

from typing import Literal

from pydantic import Field

from .common import Quality, Slot, Stamp, Strict

# Keys each tier must contain (build plan §11.2). Values are floats; a stat with
# no opportunities is None, never 0, so the app can say "not enough data".
TIER_KEYS: dict[str, tuple[str, ...]] = {
    "tier1": ("distance_m", "active_m_per_min", "sprint_m", "top_speed_kmh", "accelerations", "decelerations",
              "lateral_longitudinal_ratio", "speed_defence_ms", "speed_attack_ms"),
    "tier2": ("net_pct", "pocket_pct", "no_mans_land_pct", "avg_depth_m", "side_wall_spread_m", "corner_pct",
              "centre_offset_m", "hull_m2"),
    "tier3": ("time_to_net_s", "net_retreat_s", "net_retention_s", "transitions_per_set"),
    "tier4": ("cord_variance_m2", "depth_delta_m", "workload_share", "encroachments", "collisions", "sync_score"),
}


class PlayerMatchStats(Strict):
    """player_match_stats.v1 · one per player per match per config version."""
    stamp: Stamp
    player_id: str = Field(pattern=r"^P\d{5}$")
    slot: Slot
    side_role: Literal["D", "R", "F"]
    rally_frames: int = Field(ge=0)
    rallies: int = Field(ge=0)
    tier1: dict[str, float | None]
    tier2: dict[str, float | None]
    tier3: dict[str, float | None]
    tier4: dict[str, float | None]
    box_score: dict[str, float | None] | None = Field(None, description="Phase 2: winners, errors, serve %, lobs, overheads")
    heatmap_uri: str
    quality: Quality

    def missing_keys(self) -> dict[str, list[str]]:
        """Tier keys the producer forgot (a contract test fails on any)."""
        out = {}
        for tier, keys in TIER_KEYS.items():
            got = getattr(self, tier)
            miss = [k for k in keys if k not in got]
            if miss:
                out[tier] = miss
        return out
