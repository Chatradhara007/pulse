"""Fields every stored output carries."""
from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

# Court coordinate system, fixed for the whole codebase (build plan §6):
# X 0-10 m sidewall to sidewall, Y 0-20 m back glass to back glass, net at Y = 10.
COURT_W = 10.0
COURT_L = 20.0
NET_Y = 10.0
NET_CORD_Z = 0.88

CONTRACT_VERSIONS = (
    "match_manifest.v1", "court_calibration.v1", "rally_sync.v1", "player_track.v1",
    "ball_track.v1", "event_log.v1", "shot_record.v1", "player_match_stats.v1",
)

Slot = Literal["P1", "P2", "P3", "P4"]
Team = Literal["A", "B"]


class Strict(BaseModel):
    """Unknown fields are an error: a typo never passes silently."""
    model_config = ConfigDict(extra="forbid", frozen=True)


class Stamp(Strict):
    contract: str = Field(description='e.g. "player_track.v1"')
    match_id: UUID | None = Field(None, description="None only for per-court records (calibration)")
    code_version: str = Field(min_length=7, description="git SHA of the code that wrote it")
    model_version: str | None = Field(None, description="model registry tag; None for rule-based stages")
    config_version: str = Field(description="rating_config.yaml version")
    created_at: datetime


class Quality(Strict):
    confidence_mean: float = Field(ge=0, le=1)
    visibility_rate: float | None = Field(None, ge=0, le=1, description="share of frames with a detection")
    ambiguous_rate: float | None = Field(None, ge=0, le=1, description="share of items flagged for review")
    flags: list[str] = Field(default_factory=list, description='e.g. ["fps_30", "far_court_small"]')
