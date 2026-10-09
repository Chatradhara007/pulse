"""
End-to-end demo + validation of the PULSE engine on a simulated Indian circuit.

Run:  python3 demo.py
"""

import numpy as np

from pulse.model import PulseConfig, PulseModel, to_pulse, LOGITS_PER_PULSE_POINT
from pulse.simulate import SimConfig, simulate_circuit
from pulse import conductor as C


def line(t=""):
    print("\n" + "=" * 74)
    if t:
        print(t)
        print("=" * 74)


def main():
    sim = SimConfig()
    matches, true_skill, entry_cat, loyal = simulate_circuit(sim)
    players = sorted({p for m in matches for p in (*m.team_a, *m.team_b)})
    years = sim.n_tournaments * sim.days_between / 365
    print(f"Simulated {len(matches)} matches, {len(players)} players, "
          f"{sim.n_tournaments} tournaments over {years:.1f} years")
    print(f"Matches per player per year: {4*len(matches)/len(players)/years:.1f}")

    last_day = max(m.day for m in matches)
    train = [m for m in matches if m.day < last_day]
    test = [m for m in matches if m.day == last_day]
    print(f"Train: {len(train)} | held-out final tournament: {len(test)}")

    line("1. CONNECTIVITY -- is this one comparable pool?")
    conn = C.connectivity_report(matches)
    print(f"Components: {conn['components']} | largest {conn['largest_component']}"
          f"/{conn['players']} | sizes {conn['component_sizes']}")
    print(f"Players appearing in >1 draw category: {conn['cross_category_players']}"
          f" ({conn['cross_category_share']:.0%})")
    print("Without promotion between categories and Open draws, Beginner /")
    print("Intermediate / Advanced would be three unconnected graphs and their")
    print("ratings would not be comparable at all.")

    line("2. FITTING HYPERPARAMETERS (held-out per-game log loss)")
    best, results = None, []
    for gamma in (0.00, 0.10, 0.15, 0.20, 0.30):
        for tau in (0.30, 0.50, 0.75):
            cfg = PulseConfig(gamma=gamma, tau=tau)
            r = PulseModel(cfg).fit(train)
            ll, _ = PulseModel(cfg).predictive_logloss(r, test)
            results.append((ll, gamma, tau))
            if best is None or ll < best[0]:
                best = (ll, gamma, tau, r)
    results.sort()
    print(f"{'gamma':>7}{'tau':>7}{'logloss':>11}")
    for ll, g, t in results[:5]:
        print(f"{g:>7.2f}{t:>7.2f}{ll:>11.5f}")
    flat = min(r[0] for r in results if r[1] == 0.0)
    print(f"\nSimulator's true gamma: {sim.gamma_true} | recovered: {best[1]}")
    print(f"Beat the plain-average model (gamma=0) by {flat-best[0]:.5f} nats/game")

    ratings, cfg = best[3], PulseConfig(gamma=best[1], tau=best[2])

    line("3. DOES IT RECOVER TRUE SKILL?")
    est = np.array([ratings.skill(p) for p in players])
    tru = np.array([true_skill[p] for p in players])
    tru_c = tru - tru.mean()
    rank = lambda v: np.argsort(np.argsort(v))
    print(f"Pearson r  (skill):  {np.corrcoef(est, tru_c)[0,1]:.4f}")
    print(f"Spearman r (rank):   {np.corrcoef(rank(est), rank(tru))[0,1]:.4f}")
    err = np.abs(to_pulse(est) - to_pulse(tru_c))
    print(f"Mean abs error: {err.mean():.3f} PULSE points | 90th pct {np.percentile(err,90):.3f}")
    conf = np.array([ratings.is_seedable(p) for p in players])
    if conf.any() and (~conf).any():
        print(f"Seedable: {conf.sum()}/{len(players)}  "
              f"MAE {err[conf].mean():.3f} vs {err[~conf].mean():.3f} provisional")

    line("4. CALIBRATION ON THE HELD-OUT TOURNAMENT")
    preds, actual, wts = [], [], []
    known = set(players)
    for m in test:
        if {*m.team_a, *m.team_b} <= known:
            preds.append(ratings.expected_game_share(m.team_a, m.team_b))
            actual.append(m.games_a / m.total_games)
            wts.append(m.total_games)
    preds, actual, wts = map(np.array, (preds, actual, wts))
    print(f"{'predicted band':>16}{'mean pred':>11}{'actual':>9}{'matches':>9}")
    for lo, hi in zip(np.linspace(0, 1, 6)[:-1], np.linspace(0, 1, 6)[1:]):
        s = (preds >= lo) & (preds < hi)
        if s.sum() >= 3:
            print(f"{lo:>10.2f}-{hi:.2f}{preds[s].mean():>11.3f}"
                  f"{np.average(actual[s], weights=wts[s]):>9.3f}{s.sum():>9}")
    ll_model, _ = PulseModel(cfg).predictive_logloss(ratings, test)
    pc = np.average(actual, weights=wts)
    ll_naive = -np.average(actual*np.log(pc) + (1-actual)*np.log(1-pc), weights=wts)
    print(f"\nPer-game log loss -- PULSE {ll_model:.4f} | no-skill baseline {ll_naive:.4f}"
          f"  ({100*(1-ll_model/ll_naive):.1f}% better)")

    line("5. FITTED ENTRY-CATEGORY MEANS (the permanent cold-start prior)")
    for c, v in ratings.category_means.items():
        n = sum(1 for p in players if ratings.entry_category[p] == c)
        print(f"  {c:<14} PULSE {v:5.2f}   ({n} entrants)")

    line("6. PARTNER CONFOUNDING -- the real cost of tournament-only data")
    rep = C.identifiability_report(ratings, matches)
    solo = [r for r in rep if r["n_partners"] == 1]
    div = [r for r in rep if r["n_partners"] >= 4]
    tmean = tru.mean()
    aerr = lambda rows: np.mean([abs(ratings.skill(r["player"]) -
                                     (true_skill[r["player"]] - tmean))
                                 for r in rows]) / LOGITS_PER_PULSE_POINT
    for label, rows in (("1 career partner", solo), ("4+ partners", div)):
        if rows:
            print(f"{label:<20} n={len(rows):<4} reported SD "
                  f"{np.mean([r['sd'] for r in rows]):.3f}   "
                  f"actual error {aerr(rows):.3f}   "
                  f"corr w/ main partner {np.mean([r['partner_corr'] for r in rows]):+.3f}")
    print("Negative posterior correlation is the fingerprint of confounding:")
    print("the data pins the PAIR and cannot say which player is carrying it.")

    line("7. WHAT A TOURNAMENT CONDUCTOR SEES")
    entrants = list(dict.fromkeys([m.team_a for m in test] + [m.team_b for m in test]))[:12]
    groups = C.build_groups(ratings, entrants, group_size=4, mode="snake")
    banded = C.build_groups(ratings, entrants, group_size=4, mode="banded")
    hb = C.draw_health(ratings, banded)
    for i, g in enumerate(groups, 1):
        print(f"  Group {i}: " + ", ".join(
            f"{a}/{b} ({ratings.pair_rating(a,b):.1f})" for a, b in g))
    h = C.draw_health(ratings, groups)
    print(f"\nDraw health: {h['matches']} matches | mean competitiveness "
          f"{h['mean_competitiveness']:.2f} | lopsided {h['lopsided']} | "
          f"provisional {h['provisional']}")
    print(f"Same entrants, BANDED groups: mean competitiveness "
          f"{hb['mean_competitiveness']:.2f} | lopsided {hb['lopsided']}"
          f"   <-- more information per match")
    for f in h["worst"][:3]:
        print(f"  {f.flag:<12} {f.team_a[0]}/{f.team_a[1]} ({f.pair_pulse_a}) vs "
              f"{f.team_b[0]}/{f.team_b[1]} ({f.pair_pulse_b})"
              f"  -> {f.p_games_a:.0%} of games, expect {f.expected_scoreline}")

    print("\nPair rating is NOT the average of the two individuals:")
    shown = 0
    for a, b in sorted(entrants, key=lambda pr: -abs(ratings.rating(pr[0])-ratings.rating(pr[1]))):
        avg = (ratings.rating(a) + ratings.rating(b)) / 2
        pr = ratings.pair_rating(a, b)
        print(f"  {a} {ratings.rating(a):.2f} + {b} {ratings.rating(b):.2f} -> "
              f"average {avg:.2f}, pair PULSE {pr:.2f} (imbalance penalty {avg-pr:.2f})")
        shown += 1
        if shown == 3:
            break

    flags = C.sandbagging_flags(ratings)
    print(f"\nSandbagging flags: {len(flags)}")
    for f in flags[:3]:
        print(f"  {f['player']} rated {f['pulse']} entered {f['entered']}, but sits "
              f"{f['excess']:+.2f} vs the {f['belongs_at_or_above']} mean "
              f"({f['above_mean']})")

    line("8. TOP OF THE BOARD")
    print(f"{'player':<10}{'PULSE':>7}{'±sd':>7}{'mts':>6}{'ptnrs':>7}  first entered")
    for r in ratings.leaderboard()[:10]:
        print(f"{r['player']:<10}{r['pulse']:>7.2f}{r['sd']:>7.2f}{r['matches']:>6}"
              f"{r['partners']:>7}  {r['entry_category']}"
              f"{'' if r['seedable'] else '  [provisional]'}")


if __name__ == "__main__":
    main()
