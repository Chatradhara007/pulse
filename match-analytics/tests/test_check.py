import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ma.check import between, measure  # noqa: E402


def test_marks_become_accuracy():
    hit = lambda f, end=None: {"frame": f, "player": 0, "end": end}
    a = {"rally_list": [{"hits": [hit(1), hit(2), hit(3, "winner")]}, {"hits": [hit(4), hit(5, "winner")]}]}
    c = {"marks": {"1-0": "right", "2-0": "none", "3-0": "end", "4-0": "player", "5-0": None}, "missed": [{"t": 1, "rally": 0}, {"t": 9, "rally": 1}], "full": [0]}
    m = measure(a, c)
    assert m == {"real shots": (3, 4), "right player": (2, 3), "right shot type": (3, 3), "right winner or error": (0, 1), "shots found": (2, 3)}
    lo, hi = between(9, 10)
    assert .55 < lo < .65 and .97 < hi < 1
