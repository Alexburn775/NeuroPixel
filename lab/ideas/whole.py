"""Full Silesia/mozilla TAR validation, plus separate-process JAR bench."""
import io,json,sys,resource,subprocess,tarfile,time,platform
from pathlib import Path
import study as s
def parts(a):
    with tarfile.open(fileobj=io.BytesIO(a),mode='r:') as t:
        for f in t:
            if f.isfile() and f.name.endswith('.jar'):
                yield f.offset_data,f.size
def full(a):
    pos=0;pack=[];n=0
    for start,length in parts(a):
        transformed,_=s.lift(a[start:start+length])
        pack.extend([s.II.pack(start-pos,len(transformed)),a[pos:start],transformed])
        n+=1;pos=start+length
    return b'NT01'+s.U.pack(n)+b''.join(pack)+a[pos:]
def recover(b):
    s.check(b[:4]==b'NT01')
    out=[];p=8
    for _ in range(s.U.unpack_from(b,4)[0]):
        g,n=s.II.unpack_from(b,p);p+=8
        out.append(b[p:p+g]);p+=g
        out.append(s.unlift(b[p:p+n]));p+=n
    return b''.join(out)+b[p:]
def bench(a,method):
    data=[a[i:i+n] for i,n in parts(a)]
    del a
    z=s.zs.ZstdCompressor(level=9)
    d=s.zs.ZstdDecompressor()
    for iteration in range(6):
        start=time.perf_counter()
        if method=='H7':
            c=[z.compress(s.lift(x)[0]) for x in data]
        else:
            c=[z.compress(x) for x in data]
        enc=time.perf_counter()
        if method=='H7':
            o=[s.unlift(d.decompress(x)) for x in c]
        else:
            o=[d.decompress(x) for x in c]
        end=time.perf_counter()
        s.check(o==data)
        s.report(test=method,iteration=iteration,warmup=iteration==0,size=sum(map(len,c)),enc=enc-start,
                 dec=end-enc,process_peak_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,equal=True)
        del c,o
if __name__=='__main__':
    s.ROOT=Path(sys.argv[1])
    s.MANIFEST=json.loads((s.PROJECT/'lab/manifest.json').read_text())
    if len(sys.argv)>2:
        bench(s.corpus('silesia/mozilla'),sys.argv[2])
    else:
        s.report(os=platform.system(),machine=platform.machine(),python=platform.python_version(),zlib=s.zlib.ZLIB_RUNTIME_VERSION,zstd=s.zs.ZSTD_VERSION)
        for m in ['base','H7']:
            subprocess.run([sys.executable,'-B',__file__,sys.argv[1],m],check=True)
        a=s.corpus('silesia/mozilla')
        s.LEVELS=[3,9]
        s.pair('H7-whole','silesia/mozilla',a,full(a),recover)
