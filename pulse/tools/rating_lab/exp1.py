from lab import *
import trueskill
allm=np.arange(len(R))
th,c=fit_bt(allm,first); pul=lambda t:5+t/L2P
print("V0 (current PULSE): category means (PULSE pts):",np.round(pul(c),2))
for nm in ["Vishnu","Visakh V S","Krishna Teja","Vishnu Pullela"]:
    print(f"   {nm:16s} {pul(th[N.index(nm)]-th.mean()):.2f}")   # should be close to 6.13/6.73/5.41/6.61

# ---------- candidates ----------
spread=np.array([-1.8,0,1.8])*L2P
def bt_variant(entry,gamma,s,cmean,csd):
    def m(train,test):
        t,_=fit_bt(train,entry,gamma,s,cmean,csd); return predict_bt(t,test,gamma)
    return m
def elo_variant(K,scale,mov=True):
    init=spread[first]  # ELO given the same level-based starting point
    def m(train,test):
        t=np.mean([elo_fit(train,init,K,scale,25,sd,mov) for sd in range(3)],axis=0); 
        T=t[teams[test]]; d=T[:,:2].mean(1)-T[:,2:].mean(1); return 1/(1+np.exp(-d*scale))
    return m
def ts_variant():
    def m(train,test):
        env=trueskill.TrueSkill(mu=0,sigma=1.2,beta=0.8,tau=0.0,draw_probability=0.0)
        rs=[env.create_rating(spread[first[p]]*1.0,1.2) for p in range(nP)]
        best=None
        for ep in range(3):
            for k in np.random.default_rng(ep).permutation(train):
                a=teams[k]; ta=(rs[a[0]],rs[a[1]]); tb=(rs[a[2]],rs[a[3]])
                ranks=[0,1] if ga[k]>gb[k] else [1,0]
                if ga[k]==gb[k]: continue
                na,nb=env.rate([ta,tb],ranks=ranks)
                for i,r in zip(a,list(na)+list(nb)): rs[i]=r
        mu=np.array([r.mu for r in rs]); T=mu[teams[test]]
        d=T[:,:2].mean(1)-T[:,2:].mean(1); return 1/(1+np.exp(-d*0.9))
    return m
base=0.5
def naive():            # predict 50/50
    return lambda tr,te: np.full(len(te),0.5)
res=[]
def run(name,m,reps=6):
    ll,ac=cv(m,reps); res.append((name,ll,ac)); print(f"{name:58s} logloss/game {ll:.4f}  winner-acc {ac:.3f}",flush=True)
run("coin flip",naive())
run("PULSE today (first-seen entry, levels unanchored)",bt_variant(first,0.15,0.9,(0,0,0),3.0))
run("PULSE, highest-level entry",bt_variant(high,0.15,0.9,(0,0,0),3.0))
run("PULSE, highest-level + ordered level anchors",bt_variant(high,0.15,0.9,tuple(spread),1.0))
for s in (0.6,1.2,1.8): run(f"   ordered anchors, prior_sd={s}",bt_variant(high,0.15,s,tuple(spread),1.0))
for g in (0.0,0.3): run(f"   ordered anchors, gamma={g}",bt_variant(high,g,0.9,tuple(spread),1.0))
for K in (12,24,48): run(f"Elo + margin (K={K}), level-based start",elo_variant(K,1.0))
run("Elo win/loss only (K=24)",elo_variant(24,1.0,mov=False))
run("TrueSkill (level-based start)",ts_variant())
