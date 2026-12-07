"""
The record: players, events and matches.

This is the source of truth. Ratings are NOT stored here, because ratings are
not data — they are a function of the match record, recomputed on demand and
cached until the record changes. There is deliberately no field, setter or
method anywhere in this module that assigns a rating.

What the engine is allowed to see
---------------------------------
`rating_matches()` is the only path from the record to the engine, and it
filters:

  - matches in events that are not RECOGNISED are excluded (a host cannot make
    their own results count — see docs/ROLES.md)
  - voided matches are excluded, but stay in the record so the audit holds
  - merged players are resolved to their surviving id, so a merge rewrites
    history correctly rather than leaving two half-rated ghosts

Persistence here is JSON, which is enough for a pilot and small enough to read
when something looks wrong. Swap `Store.load`/`Store.save` for a database when
match volume justifies it; nothing above this module needs to change.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field, asdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Iterable

from .model import Match, PulseConfig, PulseModel, PulseRatings

__all__ = ["PlayerRecord", "EventRecord", "MatchRecord", "AuditEntry", "Store",
           "DEFAULT_CONFIG"]

DEFAULT_CONFIG = PulseConfig(gamma=0.10, tau=0.50)

DRAFT, LIVE, SUBMITTED = "draft", "live", "submitted"


# ══════════════════════════════════════════════════════════════════════════
# Records
# ══════════════════════════════════════════════════════════════════════════

@dataclass
class PlayerRecord:
    id: str
    name: str
    city: str = ""
    aliases: list[str] = field(default_factory=list)   # names folded in by merges
    merged_into: str | None = None                     # set when merged away
    contact: dict = field(default_factory=dict)        # private; never public
    joined: str = ""

    @property
    def active(self) -> bool:
        return self.merged_into is None


@dataclass
class EventRecord:
    id: str
    name: str
    date: str                     # ISO yyyy-mm-dd
    category: str                 # Beginner | Intermediate | Advanced | Open
    host_id: str
    status: str = DRAFT           # draft | live | submitted
    recognised: bool = False      # counts toward ratings — an ADMIN decision
    format: str = "americano"     # americano | pairs | league


@dataclass
class MatchRecord:
    id: str
    event_id: str
    team_a: tuple[str, str]
    team_b: tuple[str, str]
    games_a: int
    games_b: int
    stage: str = "group"
    voided: bool = False
    void_reason: str = ""


@dataclass
class AuditEntry:
    when: str
    actor: str
    action: str
    detail: str
    reason: str = ""


# ══════════════════════════════════════════════════════════════════════════
# Store
# ══════════════════════════════════════════════════════════════════════════

class Store:
    """Holds the record and serves a cached rating fit.

    The cache is invalidated by every mutation. That is the whole mechanism
    that keeps ratings honest: change the record, ratings change; there is no
    other way to move a number.
    """

    def __init__(self, config: PulseConfig | None = None):
        self.players: dict[str, PlayerRecord] = {}
        self.events: dict[str, EventRecord] = {}
        self.matches: dict[str, MatchRecord] = {}
        self.audit: list[AuditEntry] = []
        self.config = config or DEFAULT_CONFIG
        self._ratings: PulseRatings | None = None
        self._fitted_at: str | None = None

    # ── identity ─────────────────────────────────────────────────────────
    def resolve(self, player_id: str) -> str:
        """Follow a merge chain to the surviving player id."""
        seen = set()
        while True:
            p = self.players.get(player_id)
            if p is None or p.merged_into is None:
                return player_id
            if player_id in seen:                 # defensive: never loop
                return player_id
            seen.add(player_id)
            player_id = p.merged_into

    def player(self, player_id: str) -> PlayerRecord | None:
        return self.players.get(self.resolve(player_id))

    def active_players(self) -> list[PlayerRecord]:
        return [p for p in self.players.values() if p.active]

    # ── what the engine sees ─────────────────────────────────────────────
    def rating_matches(self) -> list[Match]:
        """The filtered, identity-resolved match list the engine is fitted on.

        Every exclusion here is a product rule, not an optimisation.
        """
        dates = [self.events[m.event_id].date
                 for m in self.matches.values() if m.event_id in self.events]
        if not dates:
            return []
        epoch = min(date.fromisoformat(d) for d in dates)

        out: list[Match] = []
        for m in self.matches.values():
            if m.voided:
                continue
            ev = self.events.get(m.event_id)
            if ev is None or not ev.recognised:
                continue
            a = (self.resolve(m.team_a[0]), self.resolve(m.team_a[1]))
            b = (self.resolve(m.team_b[0]), self.resolve(m.team_b[1]))
            if len({*a, *b}) != 4:       # a merge can collapse a match; drop it
                continue
            ga, gb = self.rating_weight(m)
            if ga + gb == 0:
                continue
            out.append(Match(ev.id, (date.fromisoformat(ev.date) - epoch).days,
                             ev.category, a, b, ga, gb, m.stage))
        return out

    @staticmethod
    def rating_weight(m: MatchRecord) -> tuple[int, int]:
        """A super tie-break is one shootout, not eighteen games of evidence.

        Mirrors the rule in the scoring app and spec §3.1. Applied here so it
        cannot be forgotten by a caller that loads matches some other way.
        """
        if m.stage == "supertiebreak":
            return (1, 0) if m.games_a > m.games_b else (0, 1)
        return m.games_a, m.games_b

    # ── ratings (derived, cached, never settable) ────────────────────────
    def ratings(self) -> PulseRatings | None:
        """Fitted ratings. Recomputed only when the record has changed."""
        if self._ratings is None:
            ms = self.rating_matches()
            if len(ms) < 4:
                return None
            self._ratings = PulseModel(self.config).fit(ms)
            self._fitted_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        return self._ratings

    @property
    def fitted_at(self) -> str | None:
        return self._fitted_at

    def invalidate(self) -> None:
        self._ratings = None

    # ── mutations (each invalidates, each is logged by the caller) ───────
    def add_player(self, p: PlayerRecord) -> PlayerRecord:
        self.players[p.id] = p
        return p

    def add_event(self, e: EventRecord) -> EventRecord:
        self.events[e.id] = e
        self.invalidate()
        return e

    def add_match(self, m: MatchRecord) -> MatchRecord:
        self.matches[m.id] = m
        self.invalidate()
        return m

    def log(self, actor: str, action: str, detail: str, reason: str = "") -> None:
        self.audit.append(AuditEntry(
            when=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            actor=actor, action=action, detail=detail, reason=reason))

    # ── derived counts used by several screens ───────────────────────────
    def player_events(self, player_id: str) -> list[EventRecord]:
        pid = self.resolve(player_id)
        ids = {m.event_id for m in self.matches.values()
               if not m.voided and pid in
               {self.resolve(x) for x in (*m.team_a, *m.team_b)}}
        return [self.events[i] for i in ids if i in self.events]

    def player_matches(self, player_id: str,
                       include_voided: bool = False) -> list[MatchRecord]:
        pid = self.resolve(player_id)
        out = [m for m in self.matches.values()
               if (include_voided or not m.voided)
               and pid in {self.resolve(x) for x in (*m.team_a, *m.team_b)}]
        return sorted(out, key=lambda m: self.events[m.event_id].date
                      if m.event_id in self.events else "", reverse=True)

    # ── persistence ──────────────────────────────────────────────────────
    def save(self, path: str | Path) -> None:
        Path(path).write_text(json.dumps({
            "players": [asdict(p) for p in self.players.values()],
            "events": [asdict(e) for e in self.events.values()],
            "matches": [asdict(m) for m in self.matches.values()],
            "audit": [asdict(a) for a in self.audit],
        }, indent=1), encoding="utf-8")

    @classmethod
    def load(cls, path: str | Path, config: PulseConfig | None = None) -> "Store":
        s = cls(config)
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        for d in raw.get("players", []):
            s.players[d["id"]] = PlayerRecord(**d)
        for d in raw.get("events", []):
            s.events[d["id"]] = EventRecord(**d)
        for d in raw.get("matches", []):
            d["team_a"] = tuple(d["team_a"])
            d["team_b"] = tuple(d["team_b"])
            s.matches[d["id"]] = MatchRecord(**d)
        for d in raw.get("audit", []):
            s.audit.append(AuditEntry(**d))
        return s


# ══════════════════════════════════════════════════════════════════════════
# Duplicate detection
# ══════════════════════════════════════════════════════════════════════════

def _norm(name: str) -> list[str]:
    return [t for t in re.split(r"[^a-z]+", name.lower()) if t]


def name_similarity(a: str, b: str) -> float:
    """0..1 similarity built for how names are actually mistyped on entry sheets.

    Handles the common Indian-circuit cases: initials for given names
    ("V. Aakash" / "Vijay Aakash"), reordered tokens, and dropped middle names.
    """
    ta, tb = _norm(a), _norm(b)
    if not ta or not tb:
        return 0.0
    if ta == tb:
        return 1.0

    def match(x: str, y: str) -> float:
        if x == y:
            return 1.0
        if len(x) == 1 or len(y) == 1:        # initial against a full name
            return 0.75 if x[0] == y[0] else 0.0
        if x.startswith(y) or y.startswith(x):
            return 0.85
        return 0.0

    short, long = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    used, total = set(), 0.0
    for x in short:
        best, best_j = 0.0, None
        for j, y in enumerate(long):
            if j in used:
                continue
            s = match(x, y)
            if s > best:
                best, best_j = s, j
        if best_j is not None:
            used.add(best_j)
        total += best
    # penalise unmatched tokens in the longer name, but only mildly — a dropped
    # middle name is far commoner than two different people sharing a surname
    return total / len(short) * (0.85 + 0.15 * len(short) / len(long))


def duplicate_candidates(store: Store, threshold: float = 0.8) -> list[dict]:
    """Players who may be the same person, most likely first.

    The hard filter is the useful part: two people who have appeared in the
    SAME match are provably different people, so those pairs are never
    suggested however similar the names. That removes most false positives
    without any tuning.
    """
    together: set[frozenset[str]] = set()
    for m in store.matches.values():
        ids = [store.resolve(x) for x in (*m.team_a, *m.team_b)]
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                together.add(frozenset((ids[i], ids[j])))

    people = store.active_players()
    out: list[dict] = []
    for i in range(len(people)):
        for j in range(i + 1, len(people)):
            a, b = people[i], people[j]
            if frozenset((a.id, b.id)) in together:
                continue                      # played together or against: distinct
            score = name_similarity(a.name, b.name)
            reasons = []
            if score >= threshold:
                reasons.append(f"names {score:.0%} similar")
            shared = {k for k in ("phone", "email")
                      if a.contact.get(k) and a.contact.get(k) == b.contact.get(k)}
            for k in shared:
                reasons.append(f"same {k}")
            if not reasons:
                continue
            confidence = min(1.0, score * 0.7 + 0.3 * bool(shared) + 0.15 * len(shared))
            out.append({"a": a.id, "b": b.id,
                        "a_name": a.name, "b_name": b.name,
                        "confidence": round(confidence, 2),
                        "why": ", ".join(reasons) + ", never in the same match"})
    return sorted(out, key=lambda r: -r["confidence"])
