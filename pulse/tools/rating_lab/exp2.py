from lab import *
spread=np.array([-1.8,0,1.8])*L2P
def cv_match(method, reps=20, k=5):
    """mean out-of-fold log-loss per match (averaged over reps) -> paired comparison over matches"""
    acc=np.zeros(len(R)); cnt=np.zeros(len(R))
    for rep in range(reps):
        rng=np.random.default_rng(100+rep); perm=rng.permutation(len(R)); folds=np.array_split(perm,k)
        for i in range(k):
            test=folds[i]; train=np.concatenate([folds[j] for j in range(k) if j!=i])
            p=np.clip(method(train,test),1e-4,1-1e-4); n=ga[test]+gb[test]
            acc[test]+=-(ga[test]*np.log(p)+gb[test]*np.log(1-p))/n; cnt[test]+=1
    return acc/cnt
def bt(entry,gamma,s,cm,csd):
    return lambda tr,te: predict_bt(fit_bt(tr,entry,gamma,s,cm,csd)[0],te,gamma)
def elo(K):
    init=spread[first]
    def m(tr,te):
        t=np.mean([elo_fit(tr,init,K,1.0,25,sd,True) for sd in range(3)],axis=0)
        T=t[teams[te]]; return 1/(1+np.exp(-(T[:,:2].mean(1)-T[:,2:].mean(1))))
    return m
cands={
 "PULSE today":bt(first,0.15,0.9,(0,0,0),3.0),
 "PULSE fixed (highest level + ordered anchors)":bt(high,0.15,0.9,tuple(spread),1.0),
 "  same, gamma=0":bt(high,0.0,0.9,tuple(spread),1.0),
 "  same, prior_sd 1.2":bt(high,0.15,1.2,tuple(spread),1.0),
 "Elo+margin K=6":elo(6),"Elo+margin K=12":elo(12),"Elo+margin K=18":elo(18),
}
L={n:cv_match(m) for n,m in cands.items()}
ref=L["PULSE fixed (highest level + ordered anchors)"]
print(f"{'method':50s} {'logloss':>8s}  vs 'PULSE fixed' (paired, ±1 SE)")
for n,l in L.items():
    d=l-ref; print(f"{n:50s} {l.mean():8.4f}  {d.mean():+.4f} ± {d.std(ddof=1)/np.sqrt(len(d)):.4f}")
