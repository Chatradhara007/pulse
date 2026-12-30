"""Thresholds from config/rating_config.yaml, so no number lives in the code."""
from __future__ import annotations

import os
import subprocess
from functools import lru_cache
from pathlib import Path

import yaml

DEFAULT = Path(__file__).resolve().parents[2] / "config" / "rating_config.yaml"


@lru_cache(maxsize=1)
def config() -> dict:
    return yaml.safe_load(Path(os.environ.get("PULSE_CONFIG", DEFAULT)).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def code_version() -> str:
    r = subprocess.run(["git", "rev-parse", "--short=10", "HEAD"], cwd=DEFAULT.parent, capture_output=True, text=True)
    return r.stdout.strip() or "unknown"
