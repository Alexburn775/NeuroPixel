"""Small offline regression set and summary of the research journals."""
import json, statistics, random
import study as s
import cover
def read(name):return [json.loads(l) for l in (s.HERE/name).read_text().splitlines()]
def main():
    rng=random.Random(314)
    for n in (0,1,7,17,257,32768,80000):
        a=rng.randbytes(n)
        for t in (1,3):s.check(s.unbranch(s.branch(a,t)[0])==a)
        for memory in (True,False):s.check(s.case(s.case(a,memory=memory),True)==a)
    for x in (b'<a>test<a/><!-- --></a>',b'<A b="foo">text</A>',b'<bad><tag></bad>',b'<x>'*300+b'</x>'*300):
        s.check(s.markup(s.markup(x),True)==x)
    img=(s.PROJECT/'lake.png').read_bytes()
    try:cover.pack(img,b'')
    except s.zipfile.BadZipFile:pass
    else:raise ValueError('bad input accepted')
    for mode,data in [(1,b'raw'+img+b'!'),(2,s.base64.b64encode(img)),(0,b'plain')]:
        s.check(s.restore(s.wrap(img,data,mode,3))==data)
    records=read('results.jsonl')[1:]
    s.check(len(records)==70 and all(r['equal'] for r in records))
    controls=read('controls.jsonl')
    s.check(len(controls)==26 and all(r['equal'] for r in controls))
    jars=[r for r in controls if r['id']=='H7-jar']
    print('JARs',len(jars),'wins',sum(r['trial']<r['base'] for r in jars))
    for k in ('n','base','trial','entries','recipes'):
        print(k,sum(r[k] for r in jars))
    rows=read('whole.jsonl')[1:]
    s.check(len(rows)==14 and all(r['equal'] for r in rows))
    for test in ('base','H7'):
        runs=[r for r in rows if r.get('test')==test and not r['warmup']]
        s.check(len(runs)==5 and all(r['size']==sum(j['base' if test=='base' else 'trial'] for j in jars) for r in runs))
        for k in ('enc','dec'):
            print(test,k,statistics.quantiles([r[k] for r in runs],n=4,method='inclusive'))
    print('OK. Numeric checks only for the stored large-corpus journals.')
if __name__=='__main__':main()
