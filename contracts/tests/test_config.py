"""rating_config.yaml parses, carries a version, and its numbers stay consistent."""
from pathlib import Path

import yaml

CFG = yaml.safe_load((Path(__file__).resolve().parents[2] / "config" / "rating_config.yaml").read_text())


def test_has_version():
    assert CFG["version"]


def test_role_weights_sum_to_one():
    for role, w in CFG["rating"]["sub_index_weights"].items():
        assert abs(sum(w.values()) - 1.0) < 1e-9, role


def test_speed_bands_are_ordered_and_rise_with_level():
    b = CFG["speed_bands_kmh"]
    for lvl in ("beginner", "medium", "pro"):
        assert b[lvl]["slow_below"] < b[lvl]["fast_above"], lvl
    assert b["beginner"]["fast_above"] < b["medium"]["fast_above"] < b["pro"]["fast_above"]


def test_replacement_is_below_league_mean():
    assert CFG["rating"]["replacement_ppri"] < 50


def test_zones_are_ordered():
    z = CFG["zones"]
    assert 0 < z["net_max_m"] < z["transition_max_m"] < 10
