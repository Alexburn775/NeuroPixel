"""Write a source-linked CSV to stdout. Never runs a codec. Python 3.10+."""
import csv, json, sys
from pathlib import Path
here=Path(__file__).resolve().parent
root=here.parents[1]
manifest=json.loads((root/'lab/manifest.json').read_text(encoding='utf-8'))
sets={key:group for group,entries in manifest.items() for key in entries}
columns=('source','line','series','version','dataset','input','mode','codec','input_bytes','stream_bytes',
         'npa_bytes','png_bytes','encode_s','decode_s','time_scope','input_sha256','stream_sha256','archive_sha256','roundtrip','note')
sys.stdout.reconfigure(encoding='utf-8',newline='')
writer=csv.writer(sys.stdout,lineterminator='\n')
writer.writerow(columns)
def emit(p,line,series,v,r):
    name=r.get('file',r.get('name'))
    mode=r.get('mode',r.get('method',''))
    dataset=r.get('group',sets.get(name,'fixture'))
    if name in ('telemetry','telemetry.log','telemetry1.log','versions.bin','source.py','noise.bin'):dataset='fixture'
    ispng='cover' in r or (dataset=='telemetry' and series in ('stage3','stage4'))
    if name in ('telemetry','telemetry.log') and series in ('stage3','stage4'):ispng=True
    npa='' if ispng else r.get('total','')
    png=r.get('total','') if ispng else r.get('png','')
    note=''
    if r['codec'].startswith('PAQ'):note='includes PAQ header and name'
    if series=='controls':note='external codec output without NPA/PNG'
    if name=='photos' and series!='controls':note='two concatenated PNG byte streams, NPA output'
    if series=='stage4' and name=='enwik8':note='direct DICT + NP2, separate framing'
    timekind='codec' if not r.get('total') else 'pack/unpack'
    if 'elapsedWithIntermediateCheck' in r:timekind='includes intermediate check and temporary I/O'
    row=(p.relative_to(root).as_posix(),line,series,v,dataset,name,mode,r['codec'],r['n'],r['m'],npa,png,
         r.get('enc',r.get('elapsedWithIntermediateCheck','')),r.get('dec',r.get('elapsedReadAndCheck','')),
         timekind,r.get('sha',''),r.get('packed_sha',r.get('stream',r.get('compressedSha',''))),
         r.get('packed',''),r.get('equal',r.get('match')),note)
    if len(row)!=len(columns):raise ValueError(p)
    writer.writerow(row)

def rows(p):
    for line,s in enumerate(p.read_text(encoding='utf-8').splitlines(),1):
        if p.suffix=='.jsonl':
            yield line,json.loads(s)
        else:
            if p.suffix=='.md':
                if not s.startswith('|') or not s.endswith('|PASS|'):continue
                fields=s.strip('|').split('|')
            else:fields=s.split('\t')
            name,n,codec,m,e,d,ok=fields
            yield line,dict(file=name,n=int(n),codec=codec,m=int(m),enc=e,dec=d,equal=ok=='PASS')

p=root/'RESULTS-0.1.md'
for i,r in rows(p):emit(p,i,'published','0.1',r)
for directory,version in [('results','0.2'),('repeat','0.2'),('stage3','0.3'),('stage4','0.4'),('stage5','0.5'),('controls','control')]:
    paths=[here/'controls.jsonl'] if directory=='controls' else sorted((root/'lab'/directory).iterdir())
    for p in paths:
        if p.suffix not in ('.tsv','.jsonl'):continue
        v={'mixed-old':'0.3','auto04':'0.4','versions04':'0.4'}.get(p.stem,version)
        for i,r in rows(p):emit(p,i,directory,v,r)
