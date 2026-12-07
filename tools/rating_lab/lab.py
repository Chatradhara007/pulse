import json, numpy as np, collections
from scipy.optimize import minimize
D=json.load(open('deccan.json')); N=D['names']; R=D['rows']
LV={'B':0,'M':1,'P':2}; L2P=0.619   # logits per PULSE point
nP=len(N)
teams=np.array([[r['t'][0][0],r['t'][0][1],r['t'][1][0],r['t'][1][1]] for r in R])
ga=np.array([r['ga'] for r in R],float); gb=np.array([r['gb'] for r in R],float)
lvl=np.array([LV[r['level']] for r in R])
# per-player level sets
played=collections.defaultdict(list)   # in match order
for k,r in enumerate(R):
    for p in teams[k]: played[p].append(lvl[k])
first=np.array([played[p][0] if p in played else 1 for p in range(nP)])
high=np.array([max(played[p]) if p in played else 1 for p in range(nP)])

def fit_bt(train, entry, gamma=0.15, s=0.9, cmean=(0,0,0), csd=3.0, eps=0.05):
    """MAP Bradley-Terry on games (PULSE's model, one time-slice)."""
    cm=np.array(cmean,float)
    def f(x):
        th=x[:nP]; c=x[nP:]
        g=np.zeros_like(x)
        T=th[teams]; uA=T[:,0]-T[:,1]; uB=T[:,2]-T[:,3]
        sA=np.sqrt(uA**2+eps**2); sB=np.sqrt(uB**2+eps**2)
        d=0.5*(T[:,0]+T[:,1])-gamma*sA-0.5*(T[:,2]+T[:,3])+gamma*sB
        p=1/(1+np.exp(-np.clip(d,-30,30)))
        m=np.zeros(len(R),bool); m[train]=True
        n=ga+gb
        nll=-np.sum(m*(ga*np.log(p+1e-12)+(gb)*np.log(1-p+1e-12)))
        dd=m*(n*p-ga); dA=uA/sA; dB=uB/sB
        np.add.at(g,teams[:,0],dd*(0.5-gamma*dA)); np.add.at(g,teams[:,1],dd*(0.5+gamma*dA))
        np.add.at(g,teams[:,2],-dd*(0.5-gamma*dB)); np.add.at(g,teams[:,3],-dd*(0.5+gamma*dB))
        dev=th-c[entry]; nll+=0.5*np.sum(dev**2)/s**2
        g[:nP]+=dev/s**2; np.add.at(g,nP+entry,-dev/s**2)
        nll+=0.5*np.sum((c-cm)**2)/csd**2; g[nP:]+=(c-cm)/csd**2
        return nll,g
    x0=np.concatenate([cm[entry],cm])
    r=minimize(f,x0,jac=True,method='L-BFGS-B',options=dict(maxiter=3000,ftol=1e-12,gtol=1e-9))
    return r.x[:nP], r.x[nP:]

def predict_bt(th,idx,gamma=0.15,eps=0.05):
    T=th[teams[idx]]
    sA=np.sqrt((T[:,0]-T[:,1])**2+eps**2); sB=np.sqrt((T[:,2]-T[:,3])**2+eps**2)
    d=0.5*(T[:,0]+T[:,1])-gamma*sA-0.5*(T[:,2]+T[:,3])+gamma*sB
    return 1/(1+np.exp(-d))

def elo_fit(train, init, K=24, scale=1.0, epochs=30, seed=0, mov=True):
    """Elo with margin (weighted by game share), team = mean of players. Shuffled epochs averaged to remove order luck."""
    rng=np.random.default_rng(seed); th=init.copy()
    for ep in range(epochs):
        order=rng.permutation(train)
        for k in order:
            a=teams[k]; TA=th[a[:2]].mean(); TB=th[a[2:]].mean()
            p=1/(1+np.exp(-(TA-TB)*scale))
            S=ga[k]/(ga[k]+gb[k]) if mov else float(ga[k]>gb[k])
            delta=K/ (1+ep*0.5) *(S-p)/ 30.0
            th[a[:2]]+=delta; th[a[2:]]-=delta
    return th

def cv(method, reps=8, k=5):
    ll=[];acc=[];gl=[]
    for rep in range(reps):
        rng=np.random.default_rng(rep); perm=rng.permutation(len(R)); folds=np.array_split(perm,k)
        for i in range(k):
            test=folds[i]; train=np.concatenate([folds[j] for j in range(k) if j!=i])
            p=method(train,test); p=np.clip(p,1e-4,1-1e-4)
            n=ga[test]+gb[test]
            ll.append(-(ga[test]*np.log(p)+gb[test]*np.log(1-p)).sum()/n.sum())
            dec=ga[test]!=gb[test]; acc.append(np.mean(((p>0.5)==(ga[test]>gb[test]))[dec]))
    return np.mean(ll),np.mean(acc)
