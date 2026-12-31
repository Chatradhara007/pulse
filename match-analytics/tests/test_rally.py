"""One made-up game with known answers: who served, when, and who hit after that."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ma import rally  # noqa: E402

T = 1200


def game():
    """Two points. Player 1 serves from the right, then from the left. Players 0, 1 near; 2, 3 far."""
    P = np.zeros((4, T, 2))
    P[0], P[2], P[3] = [2.5, 6.], [2.5, 17.5], [7.5, 17.5]       # far player at x 2.5 stands on his own right
    P[1] = [7., 2.8]; P[0, 600:] = [7.5, 6.]; P[1, 600:] = [3., 2.8]
    P[1, 300:360, 1] = np.linspace(2.8, 7, 60); P[1, 360:600, 1] = 7; P[1, 900:960, 1] = np.linspace(2.8, 7, 60); P[1, 960:, 1] = 7      # runs to the net after serving
    return P


def test_server_and_serve_time():
    k, stood = rally.serves(game(), [(0, 550), (560, T)], (0, 1))
    assert k == 1 and abs(stood[0] - 300) < 45 and abs(stood[1] - 900) < 60


def shot(f, far, score, player=None):
    return {"frame": f, "far": far, "player": (2 if far else 1) if player is None else player, "id": 9, "score": score, "cls": np.full(4, .25)}


def test_weak_far_shot_is_kept_when_it_is_their_turn():
    C = [shot(100, False, .9), shot(135, True, .15), shot(170, False, .8), shot(205, True, .1), shot(240, False, .9)]
    assert [h["frame"] for h in rally.best_path(C)] == [100, 135, 170, 205, 240]


def test_weak_repeat_by_the_same_pair_is_dropped():
    C = [shot(100, False, .9), shot(118, False, .2), shot(135, True, .7), shot(170, False, .8)]
    assert [h["frame"] for h in rally.best_path(C)] == [100, 135, 170]


def test_serve_counts_even_when_the_model_missed_it():
    H = rally.sequence([shot(340, True, .8), shot(375, False, .8)], 1, 300, 500, False)
    assert [h["frame"] for h in H] == [300, 340, 375] and H[0]["player"] == 1
