"""
Authorisation. One function, called everywhere.

Scattered `if user.role == "admin"` checks are how a permission gets missed on
exactly one endpoint, and that is the bug you find from the outside. Every
service call routes through `can()` instead, so the whole policy is readable
in one place and testable in one test.

The matrix mirrors docs/ROLES.md. If the two ever disagree, this file wins and
the doc is wrong.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

__all__ = ["Role", "User", "PUBLIC", "can", "Denied", "require"]


class Role(str, Enum):
    PUBLIC = "public"
    PLAYER = "player"
    HOST = "host"
    ADMIN = "admin"


@dataclass(frozen=True)
class User:
    """Whoever is asking. `player_id` links a signed-in user to their record."""
    role: Role = Role.PUBLIC
    id: str = ""
    player_id: str | None = None      # set for PLAYER, and for a HOST who plays
    name: str = ""


PUBLIC = User(role=Role.PUBLIC)


class Denied(PermissionError):
    """Raised by `require`. Carries the action so the caller can log it."""

    def __init__(self, action: str, user: User):
        super().__init__(f"{user.role.value} may not {action}")
        self.action = action
        self.role = user.role


# Actions every role may take. Anything not listed is denied by default —
# a new action is invisible until it is added here deliberately.
_ALWAYS = {
    "view_public_profile",     # name, city, rating, range, seedable flag
    "search_players",
    "view_any_matches",        # match history is public (CricHeroes-style); contacts stay private
}
_GRANTS: dict[Role, set[str]] = {
    Role.PUBLIC: set(),
    Role.PLAYER: {
        "view_own_profile",
        "view_own_matches",
        "edit_own_details",
    },
    Role.HOST: {
        "view_own_profile",
        "view_own_matches",
        "edit_own_details",
        "create_event",
        "edit_own_draft_event",
        "submit_own_event",
        "view_own_event_entrants",   # includes contact details for entrants
        "preview_draw",
    },
    Role.ADMIN: {
        "view_own_profile",
        "view_own_matches",
        "edit_own_details",
        "create_event",
        "edit_own_draft_event",
        "submit_own_event",
        "view_own_event_entrants",
        "preview_draw",
        "view_any_event",
        "edit_submitted_event",      # logged
        "recognise_event",           # the host/admin trust boundary
        "merge_players",
        "void_match",
        "grant_host",
        "recompute",
        "view_health",
        "view_audit",
    },
}

# Actions that exist nowhere, for anyone, and are listed so the absence is
# explicit rather than accidental. See docs/ROLES.md.
FORBIDDEN_TO_ALL = {
    "set_rating",
    "set_uncertainty",
    "exclude_own_player_from_rating",
}


def can(user: User, action: str, resource: object | None = None) -> bool:
    """True if `user` may perform `action`, optionally on `resource`.

    `resource` carries ownership: an EventRecord with a `host_id`, or a player
    id string. Ownership checks live here rather than in the caller so that
    "hosts can edit their own draft events" cannot decay into "hosts can edit
    draft events".
    """
    if action in FORBIDDEN_TO_ALL:
        return False
    if action in _ALWAYS:
        return True
    if action not in _GRANTS.get(user.role, set()):
        return False

    # ownership constraints
    if action in {"view_own_profile", "view_own_matches", "edit_own_details"}:
        if user.role is Role.ADMIN:
            return True
        target = resource if isinstance(resource, str) else getattr(resource, "id", None)
        return target is None or target == user.player_id

    if action in {"edit_own_draft_event", "submit_own_event",
                  "view_own_event_entrants"}:
        if user.role is Role.ADMIN:
            return True
        host_id = getattr(resource, "host_id", None)
        if host_id is not None and host_id != user.id:
            return False
        # a submitted event is closed to its host; corrections go through admin
        if action == "edit_own_draft_event":
            return getattr(resource, "status", "draft") != "submitted"
        return True

    return True


def require(user: User, action: str, resource: object | None = None) -> None:
    """`can`, but raises. Use at the top of every service function."""
    if not can(user, action, resource):
        raise Denied(action, user)
