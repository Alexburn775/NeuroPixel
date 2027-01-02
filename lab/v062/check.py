"""Recalculate the report from the saved 0.6.2 journals, without external data."""
from pathlib import Path
import json, statistics, itertools, collections
root=Path(__file__).resolve().parent
def check(ok):
    if not ok: raise ValueError('inconsistent result')
def read(name,n):
    a=list(map(json.loads,(root/(name+'.jsonl')).read_text().splitlines()))
    check(len(a)==n and all(r.get('equal',True) for r in a))
    return a
def index(name,n):
    m={r['file']:r for r in read(name,n)}
    check(len(m)==n)
    return m
fresh=index('fresh',5)
hist=index('histories',4)
manifest=json.loads((root.parent/'manifest.json').read_text())
controls=index('blosc',11)
paired=index('paired',11)
for file,r in paired.items():
    g,f=file.split('/')
    check(r['sha']==(fresh[file]['sha'] if g=='fresh' else manifest[g][f]['sha256']))
    c=controls[file]
    check(c['sha']==r['sha'] and c['bytes']==min(c['scores'].values())==c['scores'][c['best']])
    orders=collections.Counter(tuple(t.keys()) for t in r['trials'])
    check(orders==collections.Counter({k:2 for k in itertools.permutations('ABC')}))
    for k in 'ABC':
        values=[x[k] for x in r['trials']]
        q,m,u=statistics.quantiles(values,method='inclusive')
        for label,x in [('q1',q),('median',m),('q3',u),('iqr',u-q)]:
            check(abs(x-r['ms'][k][label])<1e-8)
    print(file,r['base'],r['stored'],c['bytes'],*[round(r['ms'][k]['median'],3) for k in 'ABC'])
print('Fresh',*[sum(paired[f][k] for f in fresh) for k in ('base','stored')])
h=index('history',5)
for file,r in hist.items():
    check(h[file]['sha']==r['sha'] and sum(r['sizes'])==r['n']==h[file]['n'])
print('Split beats long19 on', [k for k,r in h.items() if r['split'] and r['split']<r['long19']])
docs=read('documents',30)
cases={'same':1,'inside-comment':2,'cover-comment':2,'rechunk':2,'recompressed':0,'no-picture':0}
check(len({r['producer'] for r in docs})==5)
check(len(set((r['producer'],r['case']) for r in docs))==len(docs))
for r in docs:
    check(r['mode']==cases[r['case']] and r['total']<=r['direct'] and r['web_scripts_in_node'])
for case in [*cases,'overall']:
    subset=[d for d in docs if case=='overall' or d['case']==case]
    a,b,c=[sum(r[key] for r in subset) for key in ['direct','total','doc']]
    print(case,len(subset),a,b,c,round(100*(1-b/a),2))
print('PASS journals')
