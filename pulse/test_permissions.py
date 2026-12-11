"""
Permission and integrity tests.

Run: python test_permissions.py

These are the tests worth having. A rating engine that computes well but leaks
a permission is worse than one that does neither, because the leak is invisible
until someone outside finds it.
"""

import sys

from pulse.auth import PUBLIC, Denied, Role, User, can
from pulse.store import (EventRecord, MatchRecord, PlayerRecord, Store,
                         duplicate_candidates, name_similarity)
from pulse import service as S

PASS, FAIL = [], []


def check(name, cond):
    (PASS if cond else FAIL).append(name)
    print(f"  {'ok  ' if cond else 'FAIL'}  {name}")


def denied(fn, *a, **k):
    try:
        fn(*a, **k)
        return False
    except Denied:
        return True


# ── a small world ────────────────────────────────────────────────────────
def build():
    st = Store()
    names = ["Priya Menon", "Divya Reddy", "Rohan Das", "Arjun Nair",
             "Anjali Rao", "Meera Krishnan", "Karthik Iyer", "Vikram Shetty"]
    for i, n in enumerate(names):
        st.add_player(PlayerRecord(id=f"P{i:03d}", name=n, city="Hyderabad",
                                   joined="2026-03-01",
                                   contact={"phone": f"90000000{i:02d}"}))
    st.add_event(EventRecord(id="E1", name="Hyderabad Rating Day",
                             date="2026-09-14", category="Open", host_id="H1",
                             status="submitted", recognised=True))
    st.add_event(EventRecord(id="E2", name="Warangal Open", date="2026-09-20",
                             category="Intermediate", host_id="H2",
                             status="submitted", recognised=False))
    ids = [f"P{i:03d}" for i in range(8)]
    n = 0
    for r in range(6):                      # americano-ish rotation
        order = ids[r % 8:] + ids[:r % 8]
        for k in range(0, 8, 4):
            a, b, c, d = order[k:k + 4]
            n += 1
            st.add_match(MatchRecord(id=f"M{n:03d}", event_id="E1",
                                     team_a=(a, b), team_b=(c, d),
                                     games_a=5 + (n % 3), games_b=3 - (n % 3) + 2,
                                     stage="americano"))
    n += 1
    st.add_match(MatchRecord(id="MX1", event_id="E2", team_a=("P000", "P001"),
                             team_b=("P002", "P003"), games_a=12, games_b=0))
    return st


st = build()
ADMIN = User(role=Role.ADMIN, id="A1", player_id="P000", name="Vijay")
HOST1 = User(role=Role.HOST, id="H1", name="Gachibowli PC")
HOST2 = User(role=Role.HOST, id="H2", name="Warangal PC")
PLAYER = User(role=Role.PLAYER, id="U1", player_id="P001", name="Divya")

print("\n─── ratings exist and are derived ───")
r = st.ratings()
check("engine fits from the record", r is not None and len(r.layout.players) == 8)
check("ratings are not stored on any record",
      not any(hasattr(p, "pulse") or hasattr(p, "rating")
              for p in st.players.values()))

print("\n─── nobody can set a rating ───")
check("no set_rating in the service API", not hasattr(S, "set_rating"))
for role in (Role.PUBLIC, Role.PLAYER, Role.HOST, Role.ADMIN):
    check(f"{role.value} denied set_rating",
          not can(User(role=role, id="x"), "set_rating"))
check("admin denied set_uncertainty", not can(ADMIN, "set_uncertainty"))

print("\n─── unrecognised events do not move ratings ───")
ids_before = {m.tournament_id for m in st.rating_matches()}
check("only recognised events reach the engine", ids_before == {"E1"})
S.set_event_recognised(ADMIN, st, "E2", True, reason="verified with the host")
check("recognising an event admits its matches",
      {m.tournament_id for m in st.rating_matches()} == {"E1", "E2"})
S.set_event_recognised(ADMIN, st, "E2", False, reason="revert for the test")

print("\n─── the host / admin trust boundary ───")
check("host cannot recognise an event", denied(
    S.set_event_recognised, HOST2, st, "E2", True, reason="mine"))
check("host cannot recognise even their own", not can(HOST2, "recognise_event"))
check("admin can", can(ADMIN, "recognise_event"))

print("\n─── hosts are scoped to their own events ───")
e1 = st.events["E1"]
check("host2 cannot submit host1's event", denied(S.submit_event, HOST2, st, "E1"))
check("host1 cannot edit a submitted event",
      not can(HOST1, "edit_own_draft_event", e1))
draft = EventRecord(id="E3", name="Draft", date="2026-09-28", category="Open",
                    host_id="H1", status="draft")
st.add_event(draft)
check("host1 can edit their own draft", can(HOST1, "edit_own_draft_event", draft))
check("host2 cannot edit host1's draft", not can(HOST2, "edit_own_draft_event", draft))

print("\n─── players ───")
check("player cannot merge", denied(S.merge_players, PLAYER, st, "P000", "P001", "x"))
check("player cannot void a match", denied(S.void_match, PLAYER, st, "M001", "x"))
check("player cannot see health", denied(S.health, PLAYER, st))
check("player cannot see the audit log", denied(S.audit_log, PLAYER, st))
check("match history is public: a player can read another player's matches",
      len(S.my_matches(PLAYER, st, "P005")) > 0)
check("player can read their own matches", len(S.my_matches(PLAYER, st)) > 0)

print("\n─── public ───")
prof = S.public_profile(PUBLIC, st, "P002")
check("public sees a rating", prof.get("pulse") is not None)
check("public profile leaks no contact details", "contact" not in prof)
check("public cannot see own-profile data", denied(S.my_profile, PUBLIC, st))
check("public can search", len(S.search_players(PUBLIC, st)) == 8)

print("\n─── merges rewrite identity, not ratings ───")
st.add_player(PlayerRecord(id="P900", name="D. Reddy", city="Hyderabad",
                           joined="2026-09-01", contact={"phone": "9000000001"}))
st.add_event(EventRecord(id="E4", name="Second Day", date="2026-09-21",
                         category="Open", host_id="H1", status="submitted",
                         recognised=True))
st.add_match(MatchRecord(id="M900", event_id="E4", team_a=("P900", "P004"),
                         team_b=("P005", "P006"), games_a=8, games_b=4))
before = len(st.player_matches("P001"))
res = S.merge_players(ADMIN, st, "P900", "P001", reason="same phone number")
check("merge succeeds", res["merged"])
check("history combines", len(st.player_matches("P001")) > before)
check("merged id resolves to the survivor", st.resolve("P900") == "P001")
check("merge is logged with its reason",
      any(a.action == "merge_players" and a.reason for a in st.audit))
check("ratings recomputed after merge", st.ratings() is not None)

print("\n─── two people in the same match can never be merged ───")
try:
    S.merge_players(ADMIN, st, "P002", "P003", reason="looks similar")
    check("refuses to merge co-players", False)
except ValueError as e:
    check("refuses to merge co-players", "same match" in str(e))

print("\n─── voiding is a correction, not a deletion ───")
n_before = len(st.rating_matches())
S.void_match(ADMIN, st, "M001", reason="recorded twice")
check("voided match leaves the engine's view", len(st.rating_matches()) == n_before - 1)
check("voided match stays in the record", "M001" in st.matches)
check("void reason retained", st.matches["M001"].void_reason == "recorded twice")
try:
    S.void_match(ADMIN, st, "M002", reason="")
    check("void requires a reason", False)
except ValueError:
    check("void requires a reason", True)

print("\n─── duplicate detection ───")
check("initials match a full name", name_similarity("V. Aakash", "Vijay Aakash") > 0.8)
check("reordered names match", name_similarity("Menon Priya", "Priya Menon") > 0.9)
check("different people score low", name_similarity("Rohan Das", "Meera Krishnan") < 0.4)
cands = duplicate_candidates(st)
pairs = {frozenset((c["a"], c["b"])) for c in cands}
check("co-players are never suggested",
      not any({st.resolve(x) for x in (*m.team_a, *m.team_b)} >= set(p)
              for p in pairs for m in st.matches.values() if len(p) == 2)
      or not pairs)

print("\n─── super tie-breaks stay down-weighted through the store ───")
stb = MatchRecord(id="MST", event_id="E1", team_a=("P000", "P001"),
                  team_b=("P002", "P003"), games_a=11, games_b=9,
                  stage="supertiebreak")
check("a 11-9 shootout is worth one game", Store.rating_weight(stb) == (1, 0))

print("\n─── admin sees everything a host does not ───")
check("admin lists every event", len(S.host_events(ADMIN, st)) >= 4)
check("host1 lists only their own",
      all(e["id"] != "E2" for e in S.host_events(HOST1, st)))
check("admin health runs", S.health(ADMIN, st)["players"] > 0)
check("audit log readable by admin", len(S.audit_log(ADMIN, st)) > 0)

print(f"\n{'='*58}\n{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    for f in FAIL:
        print("  FAILED:", f)
    sys.exit(1)
print("Permission model holds.")
