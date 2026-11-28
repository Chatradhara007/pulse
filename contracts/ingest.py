"""Ingest and geometry: match_manifest.v1, court_calibration.v1."""
from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from .common import Slot, Stamp, Strict, Team


class PlayerSlot(Strict):
    slot: Slot
    player_id: str = Field(pattern=r"^P\d{5}$", description='PULSE players.id, e.g. "P00042"')
    team: Team
    side_role: Literal["D", "R", "F"] = Field(description="drive (right), revés (left), flex")
    handedness: Literal["L", "R"] | None = None


class MatchManifest(Strict):
    """match_manifest.v1 · written by ingest to proc/{match_id}/manifest.json.

    One manifest = one video with the same four players throughout. An Americano
    round is its own match (vulnerability V8)."""
    stamp: Stamp
    video_uri: str = Field(description="raw/{match_id}/original.*")
    normalised_uri: str = Field(description="proc/{match_id}/video.mp4, constant frame rate")
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    fps: float = Field(gt=0)
    duration_s: float = Field(gt=0)
    court_id: UUID
    near_team_at_start: Team
    players: list[PlayerSlot] = Field(min_length=4, max_length=4)
    scoring_format: str = Field(description="tournament_categories.scoring")
    golden_point: bool
    video_offset_ms: int = Field(ge=0, description="video time of score-log time 0 (first serve)")
    level: Literal["beginner", "medium", "pro"] = Field(description="selects per-level thresholds (V13)")
    spec_flags: list[str] = Field(default_factory=list, description="below-spec warnings, e.g. fps_30")

    @model_validator(mode="after")
    def _four_distinct_players(self) -> "MatchManifest":
        slots = {p.slot for p in self.players}
        ids = {p.player_id for p in self.players}
        if len(slots) != 4 or len(ids) != 4:
            raise ValueError("players must be P1-P4, four different people")
        for team in ("A", "B"):
            if sum(p.team == team for p in self.players) != 2:
                raise ValueError(f"team {team} must have exactly two players")
        return self


class CourtCalibration(Strict):
    """court_calibration.v1 · one per fixed camera, stored on the court
    (tournament_courts.calibration) and copied to proc/{match_id}/calibration.json."""
    stamp: Stamp
    court_id: UUID
    segment_id: int = Field(ge=0, description="0 for a fixed camera; one per shot segment on broadcast")
    frame_range: tuple[int, int]
    keypoints_px: list[tuple[float, float, float]] = Field(min_length=4, max_length=12, description="(u, v, conf)")
    H: list[list[float]] = Field(description="3x3 homography, pixel -> floor metres")
    glass_px_lines: dict[str, float] | None = Field(None, description="pixel y of glass base/top for rebound ratios")
    reproj_error_m: float = Field(ge=0)

    @field_validator("H")
    @classmethod
    def _three_by_three(cls, h: list[list[float]]) -> list[list[float]]:
        if len(h) != 3 or any(len(r) != 3 for r in h):
            raise ValueError("H must be 3x3")
        return h
