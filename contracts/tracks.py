"""Row contracts for the Parquet tables (one row per frame, rally, event or shot).

Each table is written as Parquet partitioned by match_id, with the Stamp stored in
the file's key-value metadata under "pulse.stamp". These models validate rows;
PARQUET_CONTRACTS lists the exact column order writers must use.
"""
from __future__ import annotations

from typing import Any, Literal

from pydantic import Field, model_validator

from .common import COURT_L, COURT_W, Slot, Strict, Team

Zone = Literal["net", "transition", "baseline"]


class RallySyncRow(Strict):
    """rally_sync.v1 · from the volunteer score log, aligned to video frames (V10, V11)."""
    rally_id: int = Field(ge=0)
    set: int = Field(ge=1)
    game: int = Field(ge=1)
    point_score: str = Field(description='score before the point, e.g. "30-15", "40-40", "5-4 TB"')
    server_team: Team
    t_start_ms: int = Field(ge=0, description="video time")
    t_end_ms: int = Field(ge=0)
    frame_start: int = Field(ge=0)
    frame_end: int = Field(ge=0)
    winner_team: Team | None
    is_high_leverage: bool
    leverage_tier: Literal["golden_point", "break_point", "tiebreak", "30_40", "none"]
    sync_error_ms: int | None = Field(None, description="distance to the nearest ball-based point end, once known")
    source: Literal["score_log", "ocr", "manual"]

    @model_validator(mode="after")
    def _ordered(self) -> "RallySyncRow":
        if self.t_end_ms < self.t_start_ms or self.frame_end < self.frame_start:
            raise ValueError("rally ends before it starts")
        return self


class PlayerTrackRow(Strict):
    """player_track.v1 · one row per analysed frame per player. IDs are never assigned by court side."""
    frame: int = Field(ge=0)
    slot: Slot
    track_state: Literal["tracked", "predicted", "lost"]
    det_conf: float = Field(ge=0, le=1)
    bbox_u0: float
    bbox_v0: float
    bbox_u1: float
    bbox_v1: float
    X: float | None = Field(None, ge=-3, le=COURT_W + 3, description="metres; outside 0-10 when chasing outside the cage")
    Y: float | None = Field(None, ge=-3, le=COURT_L + 3)
    vX: float | None = None
    vY: float | None = None
    aX: float | None = None
    aY: float | None = None
    zone: Zone | None = None
    is_rally: bool
    feet_visible: bool = Field(True, description="False when the camera cuts the feet off (V3)")
    reid_ref: str | None = None


class BallTrackRow(Strict):
    """ball_track.v1 · one row per frame during rallies."""
    frame: int = Field(ge=0)
    visible: bool
    conf: float = Field(ge=0, le=1)
    u: float | None = None
    v: float | None = None
    X: float | None = None
    Y: float | None = None
    Z_proxy: float | None = Field(None, description="never shown to users as a true height")
    vX: float | None = None
    vY: float | None = None
    vZ: float | None = None
    speed_kmh: float | None = Field(None, ge=0)
    speed_band: Literal["slow", "medium", "fast"] | None = Field(None, description="used by rules instead of raw speed (V14)")
    phase: Literal["free_flight", "pre_bounce", "post_bounce", "wall_contact", "dead"]
    ekf_predicted: bool


EventType = Literal[
    "T1_serve", "T2_hit", "T3_net_cross", "T4_bounce", "T5_wall", "T6_point_end",
    "T7_transition", "T8_net_retreat", "T9_pressure", "T10_deep_ball", "T11_lob", "T12_aerial",
    "T13_poach", "T14_chiquita", "T15_sprint", "T16_middle_conflict", "T17_score_change",
    "T18_scene_cut", "T19_calibration_check",
]


class EventLogRow(Strict):
    """event_log.v1 · the only place stats read events from (build plan §7)."""
    event_id: int = Field(ge=0)
    rally_id: int | None = Field(None, ge=0)
    type: EventType
    frame: int = Field(ge=0)
    timestamp_ms: int = Field(ge=0)
    actor_slot: Slot | None = None
    team: Team | None = None
    ball_X: float | None = None
    ball_Y: float | None = None
    ball_Z_proxy: float | None = None
    ball_speed_kmh: float | None = None
    payload: dict[str, Any] = Field(default_factory=dict)
    confidence: float = Field(ge=0, le=1)


ShotFamily = Literal["serve", "return", "groundstroke", "lob", "volley", "overhead", "off_wall", "unknown"]


class ShotRecordRow(Strict):
    """shot_record.v1 · one row per racket contact (build plan §10.5)."""
    shot_id: int = Field(ge=0)
    rally_id: int = Field(ge=0)
    striker_slot: Slot
    attribution_confidence: float = Field(ge=0, le=1)
    ambiguous: bool
    t_contact: int = Field(ge=0, description="frame")
    shot_family: ShotFamily
    shot_class: str | None = Field(None, description="fine class, e.g. bandeja; None below confidence")
    shot_class_conf: float | None = Field(None, ge=0, le=1)
    hand_side: Literal["FH", "BH"] | None = None
    is_volley: bool
    is_aerial: bool
    contact_X: float | None = None
    contact_Y: float | None = None
    incoming_speed: float | None = None
    outgoing_speed: float | None = None
    net_clearance: float | None = None
    first_bounce_X: float | None = None
    first_bounce_Y: float | None = None
    d_glass: float | None = None
    wall_contacts: int = Field(0, ge=0)
    outcome: Literal["in_play", "winner", "forced_error", "unforced_error"]
    error_destination: Literal["net", "glass_full", "mesh", "out"] | None = None
    is_assist: bool = False
    is_poach: bool = False
    is_cbe_attempt: bool = False
    is_pressure: bool = False
    lookahead_result: str | None = None

    @model_validator(mode="after")
    def _error_has_destination(self) -> "ShotRecordRow":
        is_error = self.outcome in ("forced_error", "unforced_error")
        if is_error != (self.error_destination is not None):
            raise ValueError("error_destination is set exactly when the outcome is an error")
        return self


PARQUET_CONTRACTS: dict[str, type[Strict]] = {
    "rally_sync.v1": RallySyncRow,
    "player_track.v1": PlayerTrackRow,
    "ball_track.v1": BallTrackRow,
    "event_log.v1": EventLogRow,
    "shot_record.v1": ShotRecordRow,
}


def columns(contract: str) -> list[str]:
    """Column order a Parquet writer must use for a contract."""
    return list(PARQUET_CONTRACTS[contract].model_fields)
