"""Experimental NPX2 PNG with one recoverable ZIP member. Trusted test files only."""
from pathlib import Path
import argparse, io, struct, zipfile, zlib, hashlib

SIG=bytes.fromhex('89504e470d0a1a0a')
TAG=b'npRD'
LIMIT=32_000_000
U=struct.Struct('>I')
HEADER=struct.Struct('>4sBBIIII32s32s')
def check(ok):
    if not ok: raise ValueError('incompatible recipe or invalid input')
def sha(b): return hashlib.sha256(b).digest()
def record(tag,data):
    return U.pack(len(data))+tag+data+U.pack(zlib.crc32(tag+data))
def parse(b):
    check(len(b)<=LIMIT and b[:8]==SIG)
    pos=8
    parts=[]
    while pos+12<=len(b):
        n=U.unpack_from(b,pos)[0]
        end=pos+n+12
        check(end<=len(b) and len(parts)<65536)
        tag=b[pos+4:pos+8]
        check(zlib.crc32(b[pos+4:end-4])==U.unpack_from(b,end-4)[0])
        parts.append((tag,pos,end))
        pos=end
    check(pos==len(b) and len(parts)>=3 and parts[0]==(b'IHDR',8,33))
    check(parts[-1]==(b'IEND',len(b)-12,len(b)) and all(t!=b'IEND' for t,_,_ in parts[:-1]))
    return parts

def describe(b):
    parts=parse(b)
    check(all(t!=TAG for t,_,_ in parts))
    spans=[(i,j) for t,i,j in parts if t==b'IDAT']
    check(spans and all(x[1]==y[0] for x,y in zip(spans,spans[1:])))
    pre=b[:spans[0][0]]
    post=b[spans[-1][1]:]
    sizes=b''.join(U.pack(j-i-12) for i,j in spans)
    plan=U.pack(len(pre))+U.pack(len(spans))+sizes+pre+post
    return b''.join(b[i+8:j-4] for i,j in spans),plan

def rebuild(data,plan):
    check(len(plan)>=8)
    prefix,n=struct.unpack_from('>II',plan)
    p=8+4*n
    check(0<n<=65536 and p+prefix<=len(plan) and len(plan)+len(data)+8*n-8<=LIMIT)
    out=bytearray(plan[p:p+prefix])
    cursor=0
    for i in range(n):
        size=U.unpack_from(plan,8+i*4)[0]
        check(cursor+size<=len(data))
        out.extend(record(b'IDAT',data[cursor:cursor+size]))
        cursor+=size
    check(cursor==len(data))
    out.extend(plan[p+prefix:])
    return bytes(out)

import recipe

def unpack(png):
    parts=parse(png)
    tag,i,j=parts[-2]
    check(tag==TAG and j-i>=12+HEADER.size)
    photo=png[:i]+png[j:]
    data,_=describe(photo)
    magic,mode,method,n,pos,k,r,docsha,imgsha=HEADER.unpack_from(png,i+8)
    check(magic==b'NPX2' and mode<=2 and sha(photo)==imgsha and method<=1)
    check(0<=pos<=r<=n<=LIMIT and k+r<=LIMIT and bool(mode)==bool(k))
    d=zlib.decompressobj()
    raw=d.decompress(png[i+8+HEADER.size:j-4],k+r+1)
    check(d.eof and not d.unused_data and not d.unconsumed_tail and len(raw)==k+r)
    plan,rest=raw[:k],raw[k:]
    if mode==0:
        check(method==pos==0 and r==n)
        doc=rest
    else:
        check(k>=4)
        boundary=4+U.unpack_from(plan)[0]
        check(boundary<=k and (mode==2)==(boundary>4))
        original=photo if mode==1 else rebuild(data,plan[4:boundary])
        if not method:check(boundary==k)
        span=recipe.restore(original,plan[boundary:],n-r) if method else original
        check(len(span)+r==n)
        doc=rest[:pos]+span+rest[pos:]
    check(len(doc)==n and sha(doc)==docsha)
    return doc

def pack(photo,doc):
    check(len(doc)<=LIMIT)
    data,_=describe(photo)
    common=sha(doc),sha(photo)
    def frame(mode,method,pos,plan,rest):
        h=HEADER.pack(b'NPX2',mode,method,len(doc),pos,len(plan),len(rest),*common)
        return record(TAG,h+zlib.compress(plan+rest,9))
    best=frame(0,0,0,b'',doc)
    direct=len(photo)+len(best)
    selected=0
    if zipfile.is_zipfile(io.BytesIO(doc)):
        with zipfile.ZipFile(io.BytesIO(doc)) as archive:
            remaining=LIMIT
            for info in archive.infolist():
                if not info.filename.lower().endswith('.png') or info.flag_bits&1:continue
                if info.compress_type not in (0,8) or info.file_size>remaining:continue
                remaining-=info.file_size
                raw=archive.read(info)
                if raw==photo:
                    mode,plan=1,b''
                else:
                    try: payload,plan=describe(raw)
                    except ValueError:continue
                    if payload!=data:continue
                    mode=2
                pos=info.header_offset+30+sum(struct.unpack_from('<HH',doc,info.header_offset+26))
                end=pos+info.compress_size
                if end>len(doc) or len(plan)+len(doc)-info.compress_size>LIMIT:continue
                try:
                    code=recipe.make(doc[pos:end],raw) if info.compress_type else b''
                except ValueError:
                    continue
                plan=U.pack(len(plan))+plan+code
                if len(plan)+len(doc)-info.compress_size>LIMIT:continue
                candidate=frame(mode,int(bool(info.compress_type)),pos,plan,doc[:pos]+doc[end:])
                if len(candidate)<len(best):
                    best,selected=candidate,mode
    out=photo[:-12]+best+photo[-12:]
    check(len(out)<=LIMIT and unpack(out)==doc)
    return out,dict(mode=selected,direct=direct,total=len(out))

def read(p):
    check(p.is_file() and p.stat().st_size<=LIMIT)
    return p.read_bytes()
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('src',type=Path)
    parser.add_argument('dst',type=Path)
    parser.add_argument('--cover',type=Path)
    args=parser.parse_args()
    src=read(args.src)
    if args.cover:
        out,info=pack(read(args.cover),src)
        print(info)
    else: out=unpack(src)
    with args.dst.open('xb') as f:f.write(out)
