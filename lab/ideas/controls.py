"""Follow-up controls: all JARs in Silesia/mozilla, plus XZ on ooffice."""
import sys,json,io,zipfile,tarfile,lzma
from pathlib import Path
import study as s
def main():
    s.MANIFEST=json.loads((s.PROJECT/'lab/manifest.json').read_text())
    s.ROOT=Path(sys.argv[1])
    s.LEVELS=[9]
    a=s.corpus('silesia/mozilla')
    with tarfile.open(fileobj=io.BytesIO(a),mode='r:') as t:
        for f in t:
            if not f.isfile() or not f.name.endswith('.jar'):continue
            data=t.extractfile(f).read()
            b,meta=s.lift(data)
            s.pair('H7-jar',f.name,data,b,s.unlift,**meta)
            with zipfile.ZipFile(io.BytesIO(data)) as jar:
                imgs=[]
                for m in jar.infolist():
                    if not m.filename.lower().endswith('.png') or m.compress_type!=0:continue
                    p=jar.read(m)
                    if not p.startswith(s.SIG):continue
                    try:list(s.chunks(p))
                    except ValueError:continue
                    imgs.append(p)
                if not imgs:continue
                img=max(imgs,key=len)
                base=s.wrap(img,data,0,9);trial=s.wrap(img,data,1,9)
                s.check(s.restore(trial)==s.restore(base)==data)
                s.report(id='H9-jar',file=f.name,n=len(data),sha=s.sha(data),level=9,base=len(base),
                         trial=len(trial),cover=len(img),without_cover=len(s.z(data,9)),equal=True)
    data=s.corpus('silesia/ooffice')
    for threshold in (0,1,3):
        value=data if threshold==0 else s.branch(data,threshold)[0]
        c=lzma.compress(value,preset=6)
        d=lzma.decompress(c)
        s.check((s.unbranch(d) if threshold else d)==data)
        s.report(id='H12-xz',threshold=threshold,n=len(data),size=len(c),equal=True)
    c=lzma.compress(data,filters=[dict(id=lzma.FILTER_X86),dict(id=lzma.FILTER_LZMA2,preset=6)])
    s.check(lzma.decompress(c)==data)
    s.report(id='H12-xz-native-x86',n=len(data),size=len(c),equal=True)
if __name__=='__main__':main()
