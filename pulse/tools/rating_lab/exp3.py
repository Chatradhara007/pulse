from lab import *
from scipy.stats import spearmanr
spread=np.array([-1.8,0,1.8])*L2P; allm=np.arange(len(R)); pul=lambda t:5+t/L2P
rec={p:[0,0,0,0] for p in range(nP)}
for k in range(len(R)):
    for side,(f,a) in enumerate(((ga[k],gb[k]),(gb[k],ga[k]))):
        for p in teams[k][2*side:2*side+2]:
            rec[p][0]+= f>a; rec[p][1]+= f<a; rec[p][2]+=f; rec[p][3]+=a
active=[p for p in range(nP) if p in played]
def report(name,th,c):
    t=pul(th-th[active].mean()) if False else pul(th)
    wr=np.array([rec[p][2]/(rec[p][2]+rec[p][3]) for p in active])   # games won share
    r=np.array([t[p] for p in active])
    print(f"\n== {name}\n   level means: B {pul(c[0]):.2f}  M {pul(c[1]):.2f}  A {pul(c[2]):.2f}")
    print(f"   rank-corr(rating, share of games won) = {spearmanr(r,wr)[0]:.2f}")
    lv=np.array([high[p] for p in active])
    for L_,nm in ((2,'Advanced'),(1,'Intermediate'),(0,'Beginner')):
        x=r[lv==L_]; print(f"   {nm:13s} n={len(x):2d}  rating range {x.min():.2f}–{x.max():.2f}  median {np.median(x):.2f}")
    return t
th0,c0=fit_bt(allm,first); t0=report("PULSE today",th0-th0[active].mean(),c0)
for csd in (1.0,0.5):
    th1,c1=fit_bt(allm,high,0.15,0.9,tuple(spread),csd)
    t1=report(f"PULSE fixed (highest level + ordered anchors, anchor strength sd={csd})",th1,c1)
th1,c1=fit_bt(allm,high,0.15,0.9,tuple(spread),1.0); t1=pul(th1)
print("\nThe cases you flagged: a Beginner 6-0 vs an Advanced finalist")
for nm in ["Vishnu","Raju","Krishna Teja","Yashwanth","Vishnu Pullela","Visakh V S","Sai Teja","Hansh","Rahat Achanta","Atif Hyder","Showrya"]:
    p=N.index(nm); print(f"   {nm:16s} W-L {rec[p][0]}-{rec[p][1]} games {rec[p][2]}-{rec[p][3]} levels {''.join('BMP'[l] for l in sorted(set(played[p])))}  today {pul(th0[p]-th0[active].mean()):.2f} -> fixed {t1[p]:.2f}")
