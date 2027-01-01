"""Re-run the stage 0.2 compression study from independent streams.
Python >=3.10, Node.js 24. Optional CPU-heavy PAQ8L executable supplied by user.
The corpus is downloaded only with --download. No external binaries are fetched.
"""
import argparse,hashlib,json,sys,subprocess,urllib.request,zipfile,shutil,tempfile
from pathlib import Path
here=Path(__file__).resolve().parent
manifest=json.loads((here/'manifest.json').read_text())
urls={
 'calgary':'https://codeload.github.com/pfalcon/canterbury-corpus/zip/c380ef9dc1dc62691757fdfeebdc2f85710e1e46',
 'canterbury':'https://codeload.github.com/nabcouwer/cantrbry/zip/110a81a54fd74b66c74ce836e44d8ca70ed346ea',
 'enwik8':'https://mattmahoney.net/dc/enwik8.zip',
 'silesia':'https://sun.aei.polsl.pl/~sdeor/corpus/silesia.zip'}
def valid(b,meta):
    return len(b)==meta['size'] and hashlib.sha256(b).hexdigest()==meta['sha256']
def get(group,data):
    data.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryFile() as tmp:
        with urllib.request.urlopen(urls[group],timeout=150) as r: shutil.copyfileobj(r,tmp)
        tmp.seek(0)
        with zipfile.ZipFile(tmp) as z:
            for name,m in manifest[group].items():
                entries=[e for e in z.infolist() if Path(e.filename).name==name and e.file_size==m['size']]
                if len(entries)!=1: raise ValueError(name)
                b=z.read(entries[0])
                if not valid(b,m): raise ValueError('Unexpected corpus file '+name)
                f=data/name
                if not f.exists():
                    with f.open('xb') as out:out.write(b)
def run(args,out):
    print(out,flush=True)
    with out.open('x',encoding='utf8') as fp:
        subprocess.run(args,stdout=fp,check=True)
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--download',action='store_true')
    p.add_argument('--data',type=Path,required=True,help='directory containing canterbury/, silesia/, enwik8')
    p.add_argument('--out',type=Path,required=True,help='new output directory')
    p.add_argument('--only',choices=list(urls))
    p.add_argument('--paq8l',type=Path,help='path to user-supplied PAQ8L for Canterbury')
    args=p.parse_args()
    args.out.mkdir(parents=True,exist_ok=False)
    for group in ([args.only] if args.only else urls):
        data=args.data if group=='enwik8' else args.data/group
        if args.download: get(group,data)
        files=[data/name for name in manifest[group]]
        for f in files:
            if not valid(f.read_bytes(),manifest[group][f.name]): raise ValueError('Input mismatch '+str(f))
        codecs='NP1,NP1-M,zstd-3,zstd-9,zstd-19,brotli-6,deflate-9'
        if group in ('canterbury','calgary'): codecs+=',brotli-11'
        run(['node',here/'run.cjs',codecs,*files],args.out/(group+'.jsonl'))
        run([sys.executable,here.parent/'lzma_bench.py',*files],args.out/(group+'.tsv'))
        if args.paq8l and group=='canterbury':
            run([sys.executable,here/'paq.py',args.paq8l,*files],args.out/'paq8l.jsonl')
