# Copyright (c) 2026 LFC Foundry. MIT License. How the word lists in vendor/word-lists were made (needs numpy and the npm packages named in vendor/word-lists/README.md unpacked under dl/).
import json,re,random,sys,struct,numpy as np
D='dl/'
b=open(D+'pot/package/model.safetensors','rb').read(); n=struct.unpack('<Q',b[:8])[0]
E=np.frombuffer(b[8+n:],dtype='<f4').reshape(29528,256).copy()
V=[l.rstrip('\n') for l in open(D+'pot/package/vocab.txt',encoding='utf8')]; ix={w:i for i,w in enumerate(V)}
def pieces(w):
    o=[];s=0
    while s<len(w):
        e=len(w)
        while e>s:
            t=('##' if s else '')+w[s:e]
            if t in ix: o.append(ix[t]);break
            e-=1
        if e==s:return []
        s=e
    return o
norm=lambda M:M/np.maximum(1e-9,np.linalg.norm(M,axis=-1,keepdims=True))
def pca(M,k):
    keep=[i for i,w in enumerate(V) if w.isalpha() and w.isascii() and len(w)>1]
    X=M[keep]; c=X.mean(0); u,s,vt=np.linalg.svd((X-c)[::3],full_matrices=False); return M@vt[:k].T
def q8(M):
    s=np.abs(M).max(1,keepdims=True); return np.round(M/np.maximum(s,1e-9)*127)/127*s
T={'256 float':E,'64 int8':q8(pca(E,64)),'48 int8':q8(pca(E,48)),'32 int8':q8(pca(E,32))}
# wordnet nouns
syn={};idx={}
for l in open(D+'wn/package/dict/data.noun',encoding='latin1'):
    if l[0]==' ':continue
    p=l.split(' ');o=p[0];wc=int(p[3],16);i=4+2*wc;pc=int(p[i]);i+=1;h=[]
    ws=[p[4+2*j].lower() for j in range(wc)]
    for j in range(pc):
        if p[i]in('@','@i') and p[i+2]=='n':h.append(p[i+1])
        i+=4
    syn[o]=(ws,h)
for l in open(D+'wn/package/dict/index.noun',encoding='latin1'):
    if l[0]==' ':continue
    p=l.split();k=int(p[2]);idx[p[0]]=p[-k:]
sys.setrecursionlimit(10000);anc={}
def A(o):
    if o not in anc:
        s={o}
        for h in syn[o][1]: s|=A(h)
        anc[o]=s
    return anc[o]
cnt={}
for o in syn:
    for a in A(o):cnt[a]=cnt.get(a,0)+1
import math
N=len(syn);IC={o:1-math.log(cnt[o])/math.log(N) for o in syn}
def wn(a,b):
    m=0
    for x in idx.get(a,[])[:4]:
        for y in idx.get(b,[])[:4]:
            c=A(x)&A(y)
            if c: q=max(IC[z] for z in c); d=IC[x]+IC[y]; m=max(m,2*q/d if d else 0)
    return m
if __name__=='__main__':
    random.seed(5);moby=[l.strip().lower().split(',') for l in open(D+'moby/package/words.txt',encoding='latin1')]
    nouns=[w for w in idx if w.isalpha() and w in ix]; ns=set(nouns)
    pos=[]
    for l in random.sample(moby,9000):
        r=l[0]
        if r in ns:
            c=[w for w in l[1:] if w in ns and w[:3]!=r[:3]]
            if c:pos.append((r,random.choice(c)))
    neg=[(random.choice(pos)[0],random.choice(pos)[1]) for _ in pos]
    def auc(f):
        P=np.array([f(*x) for x in pos]);Q=np.sort([f(*x) for x in neg]);return (np.searchsorted(Q,P,'left')+np.searchsorted(Q,P,'right')).mean()/2/len(Q)
    print(len(pos),'moby pairs');res={}
    vec={}
    for k,M in T.items():
        def f(a,b,M=M):
            x=M[pieces(a)].sum(0);y=M[pieces(b)].sum(0);return float(x@y/(np.linalg.norm(x)*np.linalg.norm(y)+1e-9))
        vec[k]=f;print(k,round(auc(f),3))
    print('wordnet',round(auc(wn),3))
    for a,b in ['car automobile','doctor physician','wheat barley','copper zinc','oil petroleum','king queen','cotton textiles','fish seafood','coal gas','island archipelago','car banana','wheat tungsten','mosque church','drought flood','war conflict','bank river','coffee tea','steel iron']and[s.split() for s in 'car automobile;doctor physician;wheat barley;copper zinc;oil petroleum;king queen;cotton textiles;fish seafood;coal gas;island archipelago;car banana;wheat tungsten;mosque church;drought flood;war conflict;bank river;coffee tea;steel iron'.split(';')]:
        print(a,b,*[round(vec[k](a,b),2) for k in vec],round(wn(a,b),2))
