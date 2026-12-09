"""Every fixture validates against its contract, and the rules each contract
promises (four distinct players, 3x3 H, errors have a destination) hold.

Run from the repo root:  python -m pytest contracts/tests -q
"""
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from contracts import (
    PARQUET_CONTRACTS, CourtCalibration, MatchManifest, PlayerMatchStats, CONTRACT_VERSIONS,
)
from contracts.tracks import columns

FIX = Path(__file__).resolve().parents[2] / "testdata" / "fixtures"
SINGLE = {"match_manifest.v1": MatchManifest, "court_calibration.v1": CourtCalibration,
          "player_match_stats.v1": PlayerMatchStats}


def load(name):
    return json.loads((FIX / f"{name}.json").read_text())


def test_every_contract_has_a_fixture():
    for c in CONTRACT_VERSIONS:
        assert (FIX / f"{c}.json").exists(), f"missing fixture for {c}"


@pytest.mark.parametrize("name", sorted(SINGLE))
def test_single_record_fixtures_validate(name):
    obj = SINGLE[name].model_validate(load(name))
    assert obj.stamp.contract == name


@pytest.mark.parametrize("name", sorted(PARQUET_CONTRACTS))
def test_row_fixtures_validate(name):
    rows = load(name)
    assert rows, "fixture has at least one row"
    for r in rows:
        PARQUET_CONTRACTS[name].model_validate(r)


def test_manifest_needs_four_different_players():
    m = load("match_manifest.v1")
    m["players"][3]["player_id"] = m["players"][0]["player_id"]
    with pytest.raises(ValidationError):
        MatchManifest.model_validate(m)


def test_manifest_needs_two_per_team():
    m = load("match_manifest.v1")
    m["players"][2]["team"] = "A"
    with pytest.raises(ValidationError):
        MatchManifest.model_validate(m)


def test_calibration_h_is_3x3():
    c = load("court_calibration.v1")
    c["H"] = c["H"][:2]
    with pytest.raises(ValidationError):
        CourtCalibration.model_validate(c)


def test_unknown_fields_are_rejected():
    c = load("court_calibration.v1")
    c["reproj_error_cm"] = 6
    with pytest.raises(ValidationError):
        CourtCalibration.model_validate(c)


def test_error_outcome_needs_destination():
    s = load("shot_record.v1")[1]
    s["error_destination"] = None
    with pytest.raises(ValidationError):
        PARQUET_CONTRACTS["shot_record.v1"].model_validate(s)


def test_stats_fixture_has_every_tier_key():
    s = PlayerMatchStats.model_validate(load("player_match_stats.v1"))
    assert s.missing_keys() == {}


def test_parquet_column_order_is_frozen():
    # Changing a column order or name is a contract change: bump the version.
    assert columns("rally_sync.v1")[:4] == ["rally_id", "set", "game", "point_score"]
    assert columns("player_track.v1")[:3] == ["frame", "slot", "track_state"]
    assert "striker_slot" in columns("shot_record.v1")
