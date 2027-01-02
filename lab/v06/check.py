"""Cross-check saved measurements without launching any codec or needing corpora."""
import json, statistics
from pathlib import Path
root=Path(__file__).resolve().parent
def check(ok):
    if not ok: raise ValueError('inconsistent results')
def rows(name,count):
    records=list(map(json.loads,(root/(name+'.jsonl')).read_text(encoding='utf8').splitlines()))
    check(len(records)==count and all(x['equal'] is True for x in records))
    return records
bench=rows('bench',10)
speed=rows('speed',8)
for item in bench+speed:
    runs=item['runs']
    check(len(runs)==item['count']>=5 and item['peakRSSKiB']>0)
    for key,s in item['summary'].items():
        q1,m,q3=statistics.quantiles([r[key] for r in runs],method='inclusive')
        for label,v in [('q1',q1),('median',m),('q3',q3),('iqr',q3-q1)]:
            check(abs(s[label]-v)<0.00002)
    print(item['file'],item['mode'],item['total'],round(item['summary']['pack_ms']['median'],2))
old,new=[x for x in bench if x['file']=='edited']
check(old['sha']==new['sha'] and old['hash']==new['hash'])
check(next(r for r in bench if r['file']=='limit')['peakRSSKiB']<=1536*1024)
manifest=json.loads((root.parent/'manifest.json').read_text())
route=rows('route',14)
for a,b in zip(rows('stride',14),route):
    g,_,f=a['file'].partition('/')
    check(manifest[g][f or g]['sha256']==a['sha256'])
    check(a['file']==b['file'] and a['stride']==b['s'] and a['base']==b['base'])
    scores=[a[k] for k in ('base','shuffle','predict')]
    check(1+scores[b['mode']]==b['bytes'] and 1+min(scores)==b['best'])
silesia=[r for r in route if r['file'].startswith('silesia/')]
check(len({r['file'] for r in silesia})==12)
print('Silesia',*[sum(r[k] for r in silesia) for k in ('base','bytes','best')])
controls=rows('controls',27)
check(len(set(r['sha'] for r in controls))==len(controls))
for r in controls:
    g,f=r['file'].split('/')
    check(manifest[g][f]['sha256']==r['sha'])
    if r['seenInRoute']:
        check(next(x['bytes'] for x in route if x['file']==r['file'])==r['z9']['selected'])
        print(r['file'],r['z19']['base'],r['z19']['selected'],r['xz9e'])
extra=[r for r in controls if not r['seenInRoute']]
for level in ['z9','z19']:
    print('Additional files',len(extra),level,*[sum(r[level][k] for r in extra) for k in ('base','selected','best')])
for x in speed:
    r=next(r for r in controls if r['file']==x['file'])
    check(x['sha']==r['sha'] and x['stored']==r['z9']['base' if x['mode']=='ZSTD-9' else 'selected'])
for x in rows('shared',6):
    check(x['modified_cover']==(x['recipe_png'] is None))
    check(x['total']==min(x['direct_png'],x['recipe_png'] or x['direct_png']))
for name,count in [('split',7),('front',6),('alphabet',6),('schema',5)]:
    rows(name,count)
print('PASS saved measurements')
