# Copyright (c) 2026 LFC Foundry. MIT License. How the word lists in vendor/word-lists were made (needs numpy and the npm packages named in vendor/word-lists/README.md unpacked under dl/).
import sys;sys.path.insert(0,'.')
import re,json,gzip,base64
exec(open('words.py').read().split("if __name__")[0])
# word table: 48 numbers a word, one byte each
M=pca(E,48);keep=[i for i,w in enumerate(V) if re.fullmatch(r'(##)?[a-z]+',w)]
X=M[keep];X=X-X.mean(0)*0;s=np.abs(X).max(1,keepdims=True);sc=np.percentile(s,99.5);Q=np.clip(np.round(X/sc*127),-127,127).astype('i1')
w=' '.join(V[i] for i in keep)
# kinds: noun tree, common words only
com=[x for x in idx if (x.isalpha() and x in ix and x.isascii()) or ('_' in x and all(p in ix for p in x.split('_')) and len(x)<22 and x.count('_')==1)]
use=set();lem={}
for x in com:
    lem[x]=idx[x][:3]
    for o in lem[x]:use|=A(o)
ids={o:i for i,o in enumerate(sorted(use,key=lambda o:(len(A(o)),o)))}
rows=[]
for o in ids:
    rows.append(syn[o][0][0]+'|'+','.join(str(ids[h]) for h in syn[o][1])+'|'+str(cnt[o]))
kinds='\n'.join(rows);lemt='\n'.join(x+'|'+','.join(str(ids[o]) for o in v) for x,v in lem.items())
print('words',len(keep),'nouns',len(com),'kinds',len(ids))
json.dump({'w':w,'k':kinds,'n':lemt},open('tables.json','w'));Q.tofile('vec.bin')
t=len(gzip.compress(open('tables.json','rb').read(),9));v=len(gzip.compress(Q.tobytes(),9));print('gz tables',t,'gz vec',v,'raw vec',Q.nbytes)
# opposites, from the adjective part of WordNet: each word's cluster, and the cluster it is the opposite of
adj={};
for l in open(D+'wn/package/dict/data.adj',encoding='latin1'):
    if l[0]==' ':continue
    p=l.split(' ');wc=int(p[3],16);ws=[re.sub(r'\(.*','',p[4+2*j]).lower() for j in range(wc)];i=4+2*wc;pc=int(p[i]);i+=1;pt=[]
    for j in range(pc):pt.append((p[i],p[i+1],p[i+2]));i+=4
    adj[p[0]]=(p[2],ws,pt)
rank={}
for l in open(D+'wn/package/dict/index.adj',encoding='latin1'):
    if l[0]==' ':continue
    p=l.split();k=int(p[2]);rank[p[0]]=p[-k:][:2]
opp=[]
for w,ss in rank.items():
    if w not in ix or not w.isalpha():continue
    c=set();a=set()
    for o in ss:
        for h in ([o] if adj[o][0]=='a' else [t for s,t,q in adj[o][2] if s=='&']):
            an=[t for s,t,q in adj[h][2] if s=='!' and q=='a']
            if an:c.add(h);a|=set(an)
    if c:opp.append((w,c,a))
cl={h:i for i,h in enumerate(sorted({h for _,c,a in opp for h in c|a}))}
t=json.load(open('tables.json'));t['o']='\n'.join(w+'|'+','.join(str(cl[x]) for x in sorted(c))+'|'+','.join(str(cl[x]) for x in sorted(a)) for w,c,a in opp);json.dump(t,open('tables.json','w'));print('opposites',len(opp),len(t['o']))
