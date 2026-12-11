"""
The layer the screens call.

Each function maps to something visible in `app/roles.html`, takes the viewing
user as its first argument, and checks permission before it touches the record.
Nothing above this module talks to the store directly — that is what keeps the
permission model in one place.

Everything returns plain dicts and lists, so this sits equally behind a JSON
API, a template renderer or a notebook.

There is no `set_rating`. Deliberately, permanently. Admin actions change the
record and the engine recomputes; see `docs/ROLES.md`.
"""

from __future__ import annotations

from datetime import date
from typing import Iterable

from .auth import Role, User, can, require
from .conductor import band, build_groups, draw_health, connectivity_report
from .coldstart import assess_rollout
from .store import (DRAFT, LIVE, SUBMITTED, EventRecord, MatchRecord,
                    PlayerRecord, Store, duplicate_candidates)

__all__ = [
    "public_profile", "search_players", "my_profile", "my_matches",
    "host_events", "preview_draw", "submit_event",
    "health", "merge_queue", "merge_players", "void_match",
    "set_event_recognised", "audit_log", "recompute",
]

SEEDABLE_SD = 0.75


# ══════════════════════════════════════════════════════════════════════════
# Shared shaping
# ══════════════════════════════════════════════════════════════════════════

def _rated(store: Store, pid: str):
    """(ratings, resolved_id) or (None, resolved_id) if the player has no rating."""
    r = store.ratings()
    rid = store.resolve(pid)
    if r is None or rid not in r.layout.players:
        return None, rid
    return r, rid


def _public_fields(store: Store, pid: str) -> dict:
    """Exactly what anyone may see. Adding a field here makes it public — check
    docs/ROLES.md before you do."""
    p = store.player(pid)
    if p is None:
        return {}
    r, rid = _rated(store, pid)
    out = {"id": rid, "name": p.name, "city": p.city,
           "rated": r is not None}
    if r is None:
        out.update({"pulse": None, "sd": None, "seedable": False,
                    "band": None, "matches": 0, "partners": 0})
        return out
    out.update({
        "pulse": round(r.rating(rid), 2),
        "sd": round(r.rating_sd(rid), 2),
        "seedable": r.is_seedable(rid, SEEDABLE_SD),
        "band": band(r.rating(rid)),
        "matches": r.n_matches.get(rid, 0),
        "partners": r.n_partners.get(rid, 0),
    })
    return out


# ══════════════════════════════════════════════════════════════════════════
# Player screen
# ══════════════════════════════════════════════════════════════════════════

def public_profile(user: User, store: Store, player_id: str) -> dict:
    """Any viewer, signed in or not. The 'universal' part of the name."""
    require(user, "view_public_profile", player_id)
    return _public_fields(store, player_id)


def search_players(user: User, store: Store, query: str = "",
                   limit: int = 50) -> list[dict]:
    require(user, "search_players")
    q = (query or "").strip().lower()
    rows = [p for p in store.active_players()
            if not q or q in p.name.lower() or q in p.id.lower()]
    out = [_public_fields(store, p.id) for p in rows]
    # rated players first, then by rating; unrated sort last alphabetically
    out.sort(key=lambda d: (not d["rated"], -(d["pulse"] or 0), d["name"]))
    return out[:limit]


def my_profile(user: User, store: Store) -> dict:
    """Own profile: the public fields, plus history and the private bits."""
    require(user, "view_own_profile", user.player_id)
    if not user.player_id:
        return {}
    data = _public_fields(store, user.player_id)
    r, rid = _rated(store, user.player_id)
    p = store.player(user.player_id)
    data["joined"] = p.joined if p else ""
    data["contact"] = dict(p.contact) if p else {}
    data["events"] = len(store.player_events(user.player_id))
    data["history"] = []
    if r is not None:
        # One point per event day. This is the honest granularity: the engine
        # fits the whole history at once, so a rating belongs to a point in
        # time, not to an individual match.
        data["history"] = [{"day": d, "pulse": round(v, 2), "sd": round(sd, 2)}
                           for d, v, sd in r.history(rid)]
    return data


def my_matches(user: User, store: Store, player_id: str | None = None) -> list[dict]:
    """Match list with per-EVENT rating movement.

    Per-match movement is not reported, and that is not an omission. Under a
    whole-history fit every match is solved simultaneously, so "what did this
    one match do to my rating" has no well-defined answer. Movement between
    consecutive event-day nodes does, and it is what a player actually wants:
    how did this event go for me.
    """
    target = player_id or user.player_id
    if player_id and store.resolve(player_id) != store.resolve(user.player_id or ""):
        require(user, "view_any_matches", player_id)
    else:
        require(user, "view_own_matches", target)
    if not target:
        return []

    r, rid = _rated(store, target)
    move: dict[int, float] = {}
    if r is not None:
        hist = r.history(rid)
        for i in range(1, len(hist)):
            move[hist[i][0]] = round(hist[i][1] - hist[i - 1][1], 2)

    epoch = None
    ds = [e.date for e in store.events.values()]
    if ds:
        epoch = min(date.fromisoformat(d) for d in ds)

    out = []
    for m in store.player_matches(target):
        ev = store.events.get(m.event_id)
        if ev is None:
            continue
        mine_a = rid in {store.resolve(x) for x in m.team_a}
        us, them = (m.team_a, m.team_b) if mine_a else (m.team_b, m.team_a)
        ga, gb = (m.games_a, m.games_b) if mine_a else (m.games_b, m.games_a)
        partner = next((x for x in us if store.resolve(x) != rid), None)
        day = (date.fromisoformat(ev.date) - epoch).days if epoch else 0
        pr = store.player(partner) if partner else None
        out.append({
            "event": ev.name, "date": ev.date, "category": ev.category,
            "recognised": ev.recognised,
            "partner": pr.name if pr else "—",
            "opponents": [store.player(x).name for x in them if store.player(x)],
            "games_for": ga, "games_against": gb,
            "won": ga > gb,
            "event_move": move.get(day),
        })
    return out


# ══════════════════════════════════════════════════════════════════════════
# Host screen
# ══════════════════════════════════════════════════════════════════════════

def host_events(user: User, store: Store) -> list[dict]:
    """A host sees their own events. An admin sees every event."""
    evs = [e for e in store.events.values()
           if user.role is Role.ADMIN or e.host_id == user.id]
    out = []
    for e in sorted(evs, key=lambda e: e.date, reverse=True):
        ms = [m for m in store.matches.values() if m.event_id == e.id]
        scored = [m for m in ms if not m.voided]
        out.append({
            "id": e.id, "name": e.name, "date": e.date, "format": e.format,
            "category": e.category, "status": e.status,
            "recognised": e.recognised,
            "matches": len(scored),
            "editable": can(user, "edit_own_draft_event", e),
            "can_submit": can(user, "submit_own_event", e) and e.status != SUBMITTED,
        })
    return out


def preview_draw(user: User, store: Store, pairs: list[tuple[str, str]],
                 group_size: int = 4, mode: str = "snake") -> dict:
    """Seeding and draw health for a proposed field.

    Read-only against ratings — a host shapes the draw, never the numbers.
    """
    require(user, "preview_draw")
    r = store.ratings()
    if r is None:
        return {"error": "no ratings yet", "groups": [], "health": {}}
    known = [(a, b) for a, b in pairs
             if store.resolve(a) in r.layout.players
             and store.resolve(b) in r.layout.players]
    resolved = [(store.resolve(a), store.resolve(b)) for a, b in known]
    if len(resolved) < 2:
        return {"error": "too few rated pairs", "groups": [], "health": {}}
    groups = build_groups(r, resolved, group_size=group_size, mode=mode)
    h = draw_health(r, groups)
    name = lambda pid: (store.player(pid).name if store.player(pid) else pid)
    return {
        "unrated_pairs": len(pairs) - len(known),
        "groups": [[{"players": [name(a), name(b)],
                     "pair_pulse": round(r.pair_rating(a, b), 2)}
                    for a, b in g] for g in groups],
        "health": {
            "matches": h.get("matches", 0),
            "mean_competitiveness": h.get("mean_competitiveness", 0),
            "lopsided": h.get("lopsided", 0),
            "provisional": h.get("provisional", 0),
            "worst": [{"a": [name(x) for x in f.team_a],
                       "b": [name(x) for x in f.team_b],
                       "share": f.p_games_a, "expect": f.expected_scoreline,
                       "flag": f.flag} for f in h.get("worst", [])[:3]],
        },
    }


def submit_event(user: User, store: Store, event_id: str) -> dict:
    """Hand results to the record. One-way for a host.

    Note what this does NOT do: it does not make the event count toward
    ratings. That is `set_event_recognised`, and only an admin may call it.
    """
    ev = store.events.get(event_id)
    if ev is None:
        raise KeyError(event_id)
    require(user, "submit_own_event", ev)
    if ev.status == SUBMITTED:
        return {"status": SUBMITTED, "changed": False}
    ev.status = SUBMITTED
    store.log(user.id, "submit_event", f"{ev.name} ({ev.id})")
    store.invalidate()
    return {"status": SUBMITTED, "changed": True,
            "recognised": ev.recognised,
            "note": "Submitted. Whether it counts toward ratings is decided separately."}


# ══════════════════════════════════════════════════════════════════════════
# Admin screen
# ══════════════════════════════════════════════════════════════════════════

def health(user: User, store: Store) -> dict:
    require(user, "view_health")
    ms = store.rating_matches()
    if len(ms) < 4:
        return {"players": 0, "seedable": 0, "components": 0,
                "matches": len(ms), "fitted_at": store.fitted_at,
                "duplicates": len(duplicate_candidates(store)),
                "events_awaiting_review": sum(
                    1 for e in store.events.values()
                    if e.status == SUBMITTED and not e.recognised),
                "actions": ["Not enough recognised matches to fit ratings yet."]}
    st = assess_rollout(ms, store.config)
    return {
        "players": st.rated,
        "seedable": st.seedable,
        "components": st.components,
        "largest_component": st.largest_component,
        "comparable": st.comparable,
        "mean_sd": round(st.mean_sd, 2),
        "mean_partners": round(st.mean_partners, 1),
        "single_partner": st.single_partner,
        "played_once": st.played_once,
        "matches": len(ms),
        "fitted_at": store.fitted_at,
        "duplicates": len(duplicate_candidates(store)),
        "events_awaiting_review": sum(1 for e in store.events.values()
                                      if e.status == SUBMITTED and not e.recognised),
        "actions": st.actions(),
    }


def merge_queue(user: User, store: Store) -> list[dict]:
    require(user, "merge_players")
    return duplicate_candidates(store)


def merge_players(user: User, store: Store, source_id: str, target_id: str,
                  reason: str) -> dict:
    """Fold `source` into `target`. The highest-value admin action there is.

    This rewrites identity, not ratings: the two match histories combine and
    the engine recomputes from the merged record.
    """
    require(user, "merge_players")
    if not reason.strip():
        raise ValueError("a merge needs a reason — it goes in the audit log")
    src, tgt = store.players.get(source_id), store.players.get(target_id)
    if src is None or tgt is None:
        raise KeyError("unknown player")
    if store.resolve(source_id) == store.resolve(target_id):
        return {"merged": False, "note": "already the same player"}

    # provably different people can never be merged
    for m in store.matches.values():
        ids = {store.resolve(x) for x in (*m.team_a, *m.team_b)}
        if store.resolve(source_id) in ids and store.resolve(target_id) in ids:
            raise ValueError(
                "these two appear in the same match, so they are different people")

    src.merged_into = target_id
    if src.name not in tgt.aliases and src.name != tgt.name:
        tgt.aliases.append(src.name)
    for k, v in src.contact.items():
        tgt.contact.setdefault(k, v)
    store.invalidate()
    store.log(user.id, "merge_players",
              f"{src.name} ({source_id}) -> {tgt.name} ({target_id})", reason)
    return {"merged": True, "surviving": target_id,
            "matches_now": len(store.player_matches(target_id))}


def void_match(user: User, store: Store, match_id: str, reason: str) -> dict:
    """Mark a match as never having happened.

    It stays in the record — voiding is a correction with a history, not a
    deletion. The engine simply stops seeing it.
    """
    require(user, "void_match")
    if not reason.strip():
        raise ValueError("voiding a match needs a reason — it goes in the audit log")
    m = store.matches.get(match_id)
    if m is None:
        raise KeyError(match_id)
    if m.voided:
        return {"voided": True, "changed": False}
    m.voided = True
    m.void_reason = reason
    store.invalidate()
    store.log(user.id, "void_match", f"{match_id} in {m.event_id}", reason)
    return {"voided": True, "changed": True}


def set_event_recognised(user: User, store: Store, event_id: str,
                         recognised: bool, reason: str = "") -> dict:
    """The host/admin trust boundary, in one function.

    A host can run an event and submit results. Only an admin decides whether
    those results move ratings — otherwise a host could lift their own players
    by inventing matches.
    """
    require(user, "recognise_event")
    ev = store.events.get(event_id)
    if ev is None:
        raise KeyError(event_id)
    if ev.recognised == recognised:
        return {"recognised": recognised, "changed": False}
    ev.recognised = recognised
    store.invalidate()
    store.log(user.id, "recognise_event" if recognised else "unrecognise_event",
              f"{ev.name} ({ev.id})", reason)
    return {"recognised": recognised, "changed": True,
            "rating_matches": len(store.rating_matches())}


def audit_log(user: User, store: Store, limit: int = 50) -> list[dict]:
    require(user, "view_audit")
    return [{"when": a.when, "actor": a.actor, "action": a.action,
             "detail": a.detail, "reason": a.reason}
            for a in reversed(store.audit)][:limit]


def recompute(user: User, store: Store) -> dict:
    require(user, "recompute")
    store.invalidate()
    r = store.ratings()
    store.log(user.id, "recompute",
              f"{len(store.rating_matches())} matches, "
              f"{len(r.layout.players) if r else 0} players")
    return {"players": len(r.layout.players) if r else 0,
            "matches": len(store.rating_matches()),
            "fitted_at": store.fitted_at}
