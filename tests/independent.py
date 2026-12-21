"""Independent standard-library check of both eight-round archive fits.
Reads archived CSVs and tree bytes directly. No JavaScript, network or V8 folder.
"""
from base64 import b64decode
from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from math import cos, erf, exp, hypot, isclose, log, log10, log1p, pi, sin, sqrt
from pathlib import Path
from struct import Struct
import csv
import json

ROOT=Path(__file__).resolve().parents[1]
REFERENCE=json.loads((ROOT/'reference/full_dry.json').read_text())
F=Struct('<f')
NODE=Struct('<fBB')
TEAMS=('AZ','FL','IN','MN')
def f32(n):
    return F.unpack(F.pack(n))[0]

def forest():
    blob=b64decode(REFERENCE['forest'])
    sections=[]
    for offset,n,base,weight,kind in REFERENCE['parts']:
        assert kind==0
        trees=[]
        for _ in range(n):
            length=blob[offset]
            offset+=1
            trees.append(list(NODE.iter_unpack(blob[offset:offset+6*length])))
            offset+=6*length
        sections.append((trees,base,weight))
    return sections
TREES=forest()

def frozen(xx):
    x=[f32(v) for v in xx]
    out=0
    for trees,base,weight in TREES:
        z=base
        for tree in trees:
            pos=0
            while True:
                value,k,left=tree[pos]
                if k==255:
                    z=f32(z+value)
                    break
                pos=left+int(x[k]>=value)
        out+=weight*(1+erf((z-log10(236))*sqrt(2)))/2
    return out

def groups():
    def valid(t,p,e):return 0<=t<=45 and 2<=p<=12 and 1<=e<2000
    earlier,later={},{}
    for key in TEAMS:
        earlier[key]=[]
        later[key]=[]
        with (ROOT/'examples'/(key+'.csv')).open(newline='') as f:
            for row in csv.DictReader(f):
                raw=[Decimal(row[k]) for k in ('water_temp_c','ph','specific_conductance_us_cm')]
                vals=[float(v.quantize(Decimal(unit),rounding=ROUND_HALF_UP)) for v,unit in zip(raw,['.1','.01','.1'])]
                if not valid(*raw) or not valid(*vals): continue
                t,p,e=vals
                d=date.fromisoformat(row['date'])
                h,m,s=map(int,row['local_time'].split(':'))
                a=d.timetuple().tm_yday*2*pi/365.25
                score=frozen((t,p,log1p(e),sin(a),cos(a),h+m/60+s/3600))
                safe=min(1-1e-6,max(1e-6,score))
                offset=log(safe/(1-safe))
                x=[1,sin(a),cos(a),sin(2*a),cos(2*a),(t-15)/10,p-7.5,(log1p(e)-log1p(300))/1.25,offset/2]
                x=[min(3,max(-3,v)) for v in x]
                y=int(Decimal(row['ecoli_per_100ml'])>235)
                dest=earlier if d.year<2025 else later
                dest[key].append((x,offset,y,row['site_id']))
    return earlier,later

def dot(x,w):
    return sum(a*b for a,b in zip(x,w))
def sigmoid(z):return 1/(1+exp(-z))

def check(profile,earlier,later):
    out=ROOT/'results'/profile
    size=9 if profile=='v81' else 8
    def linear(row,w):
        return dot(row[0],w)+(row[1] if size==9 else 0)
    w=[0.]*size
    for step in range(1,9):
        changes=[]
        for key in TEAMS:
            rows=earlier[key]
            start=w.copy()
            for _ in range(4):
                err=[sigmoid(linear(r,start))-r[2] for r in rows]
                g=[sum(d*r[0][j] for d,r in zip(err,rows))/len(rows)+(.01*val if j else 0)
                   for j,val in enumerate(start)]
                start=[v-.2*d for v,d in zip(start,g)]
            delta=[v-old for old,v in zip(w,start)]
            changes.append((min(1000,len(rows)),[v/max(1,2*hypot(*delta)) for v in delta]))
        w=[v+sum(m*u[j] for m,u in changes)/sum(m for m,_ in changes) for j,v in enumerate(w)]
        saved=json.loads((out/f'model-{step}.json').read_text())
        assert len(saved['weights'])==size
        assert all(abs(a-b)<1e-10 for a,b in zip(w,saved['weights'])), (profile,step,w,saved['weights'])
    report=json.loads((out/'report.json').read_text())
    for entry in report['teams']:
        key=entry['member']
        # Newton's method provides an independent check on the JS bisection.
        sites=defaultdict(list)
        for r in earlier[key]:sites[r[3]].append((linear(r,w),r[2]))
        effects={}
        for site,rows in sites.items():
            b=0
            for _ in range(60):
                grad,curv=3*b,3.
                for z,y in rows:
                    p=sigmoid(z+b)
                    grad+=p-y
                    curv+=p*(1-p)
                b-=max(-1,min(1,grad/curv))
                if abs(grad)<1e-10:break
            effects[site]=b
        for method in ['shared','personal']:
            scores=[(sigmoid(linear(r,w)+(effects.get(r[3],0) if method=='personal' else 0)),r[2]) for r in later[key]]
            k=len(scores)//3
            boundary=sorted(scores,reverse=True)[k-1][0]
            above=[y for s,y in scores if s>boundary]
            tied=[y for s,y in scores if s==boundary]
            caught=sum(above)+sum(tied)*(k-len(above))/len(tied)
            brier=sum((s-y)**2 for s,y in scores)/len(scores)
            metrics=entry['metrics'][method]
            assert isclose(metrics['caught'],caught,abs_tol=1e-9)
            assert isclose(metrics['brier'],brier,abs_tol=1e-9)
    print(profile,'verified all 8 checkpoints and shared and personalized metrics in all 4 teams')

if __name__=='__main__':
    if not __debug__:raise RuntimeError('Enable Python assertions')
    past,test=groups()
    assert sum(map(len,past.values()))==6338 and sum(map(len,test.values()))==1503
    for p in ['v81','regional']:check(p,past,test)
