"""CPU screening only. H3 cyclic BWT front end and H5 static per-file model.
Trusted local fixtures, no changes to NPA. Not the proposed full CM/tANS or GPU.
"""
from pathlib import Path
import sys, json, struct, hashlib
import numpy as np
import zstandard as zs

U=struct.Struct('<I')
BLOCK=65536
def check(ok):
    if not ok: raise ValueError('bad trial')
def z(a):
    return zs.ZstdCompressor(level=9).compress(a)
def unz(a):
    return zs.ZstdDecompressor().decompress(a)
def bwt(a):
    n=len(a)
    if n<2: return U.pack(0)+a
    data=np.frombuffer(a,dtype='u1')
    rank=data.astype(np.int32)
    k=1
    while k<n:
        second=np.roll(rank,-k)
        order=np.lexsort((second,rank))
        x,y=rank[order],second[order]
        rank[order[0]]=0
        rank[order[1:]]=np.cumsum((x[1:]!=x[:-1])|(y[1:]!=y[:-1]))
        if rank[order[-1]]==n-1: break
        k*=2
    return U.pack(int(np.argmax(order==0)))+data[order-1].tobytes()
def ibwt(a):
    i=U.unpack_from(a)[0]
    last=a[4:]
    steps=np.argsort(np.frombuffer(last,dtype='u1'),kind='stable').tolist()
    out=bytearray()
    for _ in last:
        i=steps[i]
        out.append(last[i])
    return bytes(out)
def blocks(a,n,fn):
    return b''.join(fn(a[i:i+n]) for i in range(0,len(a),n))
def train(a):
    # 256-byte model. Predict the most frequent next byte per context,
    # use a reversible swap of that byte with zero, then Zstd for residuals.
    b=np.frombuffer(a,dtype='u1')
    prev=np.zeros(len(b),dtype=np.int32)
    prev[1:]=b[:-1]
    counts=np.bincount(prev*256+b,minlength=65536).reshape(256,256)
    model=counts.argmax(axis=1).astype('u1')
    p=model[prev]
    return model.tobytes()+z(np.where(b==p,0,np.where(b==0,p,b)).astype('u1').tobytes())
def restore(frame):
    model=frame[:256]
    prev=0
    out=bytearray()
    for x in unz(frame[256:]):
        p=model[prev]
        prev=p if x==0 else 0 if x==p else x
        out.append(prev)
    return bytes(out)
def test(a):
    plain=z(a)
    h3=z(blocks(a,BLOCK,bwt))
    h5=train(a)
    check(unz(plain)==a and blocks(unz(h3),BLOCK+4,ibwt)==a and restore(h5)==a)
    return dict(n=len(a),sha256=hashlib.sha256(a).hexdigest(),base=len(plain),
                bwt=len(h3),model=len(h5),table=256,equal=True)
if __name__=='__main__':
    for a in [b'',b'0',b'banana',b'\0'*4096,b'ab'*33000,bytes(range(256))*257]:
        test(a)
    manifest=json.loads((Path(__file__).resolve().parents[1]/'manifest.json').read_text())
    for name in ['canterbury/alice29.txt','calgary/book1','calgary/progc','silesia/mozilla','silesia/sao','enwik8']:
        a=(Path(sys.argv[1])/name).read_bytes()
        g,f=name.split('/') if '/' in name else (name,name)
        check(hashlib.sha256(a).hexdigest()==manifest[g][f]['sha256'])
        print(json.dumps(dict(file=name,**test(a[:1048576]),numpy=np.__version__,zstandard=zs.__version__)))
