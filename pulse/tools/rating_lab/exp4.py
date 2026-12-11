from lab import *
import lab
from scipy.stats import spearmanr
spread=np.array([-1.8,0,1.8])*L2P; pul=lambda t:5+t/L2P
active=np.array([p for p in range(nP) if p in played])
centres=np.array([3.0,5.2,7.4])
W=np.maximum(ga,gb).astype(int)           # games needed to win the set, as actually played
def simulate(rng,truth_level):
    true=np.zeros(nP)
    for p in active: true[p]=(centres[truth_level[p]]-5)*L2P+rng.normal(0,0.62)
    A=np.zeros(len(R)); B=np.zeros(len(R))
    for k in range(len(R)):
        T=true[teams[k]]
        d=0.5*(T[0]+T[1])-0.15*abs(T[0]-T[1])-0.5*(T[2]+T[3])+0.15*abs(T[2]-T[3])
        p=1/(1+np.exp(-d)); a=b=0
        while a<W[k] and b<W[k]:
            if rng.random()<p: a+=1
            else: b+=1
        A[k],B[k]=a,b
    return true,A,B
def run(truth_level,label,nsim=60):
    out={m:[] for m in ("today","fixed")}
    for sim in range(nsim):
        rng=np.random.default_rng(1000+sim); true,A,B=simulate(rng,truth_level)
        lab.ga[:]=A; lab.gb[:]=B
        for m,(entry,cm,csd) in {"today":(first,(0,0,0),3.0),"fixed":(high,tuple(spread),1.0)}.items():
            th,_=fit_bt(np.arange(len(R)),entry,0.10,0.9,cm,csd)
            t=th[active]-th[active].mean()+0   # centre on population
            tr=true[active]-true[active].mean()
            out[m].append((spearmanr(t,tr)[0], np.sqrt(np.mean((pul(t)-pul(tr))**2))))
    print(f"\nTruth: {label}")
    for m,v in out.items():
        v=np.array(v); print(f"   {m:6s} rank-corr with true skill {v[:,0].mean():.3f}   error (PULSE pts, RMS) {v[:,1].mean():.2f}")
run(high,"each player's true level = the HIGHEST level they played")
run(first,"each player's true level = the level they ENTERED first (so 'playing up' players are weaker than the level they played)")
