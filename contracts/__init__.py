"""PULSE video pipeline data contracts, version 1.

Every pipeline stage reads only the stored output of the stage before it, in
these shapes (build plan §3, §6, §7, §10, §12). A change needs a pull request
approved by the producer and the consumer, plus a version bump (v1 -> v2) or an
additive minor change (v1.1: new optional field only).

    from contracts import MatchManifest, CourtCalibration, PlayerTrackRow, ...
"""
from .common import Quality, Stamp, CONTRACT_VERSIONS
from .ingest import CourtCalibration, MatchManifest, PlayerSlot
from .tracks import (
    BallTrackRow, EventLogRow, PlayerTrackRow, RallySyncRow, ShotRecordRow,
    PARQUET_CONTRACTS,
)
from .metrics import PlayerMatchStats

__all__ = [
    "Stamp", "Quality", "CONTRACT_VERSIONS",
    "MatchManifest", "PlayerSlot", "CourtCalibration",
    "RallySyncRow", "PlayerTrackRow", "BallTrackRow", "EventLogRow", "ShotRecordRow", "PARQUET_CONTRACTS",
    "PlayerMatchStats",
]
