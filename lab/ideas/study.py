"""Lossless preprocessing trials. Only use the named, trusted local fixtures.
No extraction to disk. Not a decoder for untrusted files. Python 3.12 + zstandard.
"""
import base64, hashlib, io, json, os, re, struct, sys, tarfile, zipfile, zlib
from pathlib import Path
import zstandard as zs

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
U = struct.Struct('<I')
II = struct.Struct('<II')
def sha(b): return hashlib.sha256(b).hexdigest()
def check(ok):
    if not ok: raise ValueError('verification failed')
def report(**data): print(json.dumps(data, separators=(',',':')),flush=True)
def z(b,level):
    c=zs.ZstdCompressor(level=level,threads=0).compress(b)
    check(zs.ZstdDecompressor().decompress(c)==b)
    return c
def pair(tag,name,a,packed,decode,**extra):
    check(decode(packed)==a)
    for level in LEVELS:
        ref=z(a,level)
        trial=z(packed,level)
        check(decode(zs.ZstdDecompressor().decompress(trial))==a)
        report(id=tag,file=name,n=len(a),sha=sha(a),level=level,base=len(ref),
               trial=len(trial),equal=True,**extra)

# H7. A byte-exact DEFLATE recipe for each eligible member.
# No ZIP rewriting: keep all bytes outside the selected compressed spans.
def deflate(b,level):
    c=zlib.compressobj(level,zlib.DEFLATED,-15)
    return c.compress(b)+c.flush()
def lift(a):
    keep=[];pos=0;hits=0;spans=0;eligible=0
    with zipfile.ZipFile(io.BytesIO(a)) as archive:
        check(sum(m.file_size for m in archive.infolist())<=128000000)
        for m in sorted(archive.infolist(),key=lambda m:m.header_offset):
            if m.compress_type!=8 or m.compress_size<128:continue
            i=m.header_offset
            start=i+30+sum(struct.unpack_from('<HH',a,i+26))
            end=start+m.compress_size
            check(pos<=start<end<=len(a))
            spans+=1;eligible+=m.compress_size
            raw=archive.read(m)
            for level in (6,9,1,5,4,7,8,2,3):
                if deflate(raw,level)==a[start:end]:
                    keep.extend((II.pack(start-pos,len(raw)),bytes([level]),a[pos:start],raw))
                    pos=end;hits+=m.compress_size;break
    version=zlib.ZLIB_RUNTIME_VERSION.encode()
    return (b'DF01'+bytes([len(version)])+version+U.pack(len(keep)//4)+b''.join(keep)+a[pos:],
            dict(eligible=eligible,matched=hits,entries=spans,recipes=len(keep)//4))
def unlift(b):
    check(b[:4]==b'DF01' and b[5:5+b[4]].decode()==zlib.ZLIB_RUNTIME_VERSION)
    i=5+b[4];count=U.unpack_from(b,i)[0];i+=4
    out=[]
    for _ in range(count):
        gap,n=II.unpack_from(b,i);level=b[i+8];i+=9
        out.append(b[i:i+gap]);i+=gap
        out.append(deflate(b[i:i+n],level));i+=n
    return b''.join(out)+b[i:]

# H8. Keep raw TAR spans including headers and padding. No path is extracted.
def reorder(a,variant):
    with tarfile.open(fileobj=io.BytesIO(a),mode='r:') as t:
        items=t.getmembers()
    check(items and items[0].offset==0)
    cuts=[m.offset for m in items]+[len(a)]
    def key(i):
        m=items[i];ext=Path(m.name).suffix.lower()
        prefix=a[m.offset_data:m.offset_data+min(4,m.size)]
        return (ext,) if variant=='ext' else (ext,prefix,m.size.bit_length())
    order=sorted(range(len(items)),key=key)
    spans=[a[cuts[i]:cuts[i+1]] for i in order]
    index=b''.join(II.pack(i,len(b)) for i,b in zip(order,spans))
    return b'TR01'+U.pack(len(order))+index+b''.join(spans),len(order)
def unreorder(b):
    check(b[:4]==b'TR01')
    n=U.unpack_from(b,4)[0];pos=8+n*8;spans=[None]*n
    for i in range(n):
        j,size=II.unpack_from(b,8+8*i)
        check(j<n and spans[j] is None)
        spans[j]=b[pos:pos+size];pos+=size
    check(pos==len(b))
    return b''.join(spans)

# H9. Reuse an exact, public cover in the document (binary or canonical Base64).
# The private ancillary chunk is a prototype, incompatible with NPA1.
SIG=b'\x89PNG\r\n\x1a\n'
def chunk(tag,b):
    return struct.pack('>I',len(b))+tag+b+struct.pack('>I',zlib.crc32(tag+b))
def chunks(png):
    check(png[:8]==SIG)
    i=8
    while i<len(png):
        n=struct.unpack_from('>I',png,i)[0];end=i+12+n
        tag=png[i+4:i+8];payload=png[i+8:end-4]
        check(end<=len(png) and chunk(tag,payload)==png[i:end])
        yield tag,payload,png[i:end]
        i=end
    check(i==len(png) and png[-12:]==chunk(b'IEND',b''))
def wrap(cover,a,mode,level):
    check(not any(tag==b'npRX' for tag,_,_ in chunks(cover)))
    hole=0
    if mode:
        token=cover if mode==1 else base64.b64encode(cover)
        hole=a.index(token)
        core=a[:hole]+a[hole+len(token):]
    else: core=a
    data=b'CV01'+bytes([mode])+II.pack(hole,len(a))+hashlib.sha256(a).digest()+z(core,level)
    return cover[:-12]+chunk(b'npRX',data)+cover[-12:]
def restore(png):
    parts=list(chunks(png))
    cover=SIG+b''.join(b for t,_,b in parts if t!=b'npRX')
    data,=[v for t,v,_ in parts if t==b'npRX']
    check(data[:4]==b'CV01')
    token=[b'',cover,base64.b64encode(cover)][data[4]]
    i,n=II.unpack_from(data,5)
    b=zs.ZstdDecompressor().decompress(data[45:])
    a=b[:i]+token+b[i:]
    check(len(a)==n and hashlib.sha256(a).digest()==data[13:45])
    return a
def covers():
    img=(PROJECT/'lake.png').read_bytes()
    example=(PROJECT/'Demo-PCE-100MB.png').read_bytes()
    inline=b'<img src="data:image/png;base64,'+base64.b64encode(img)+b'">'
    for name,a,m in [('inline-fixture',inline,2),('photos-fixture',img+example,1)]:
        for l in LEVELS:
            base=wrap(img,a,0,l);trial=wrap(img,a,m,l)
            check(restore(base)==restore(trial)==a)
            report(id='H9',file=name,n=len(a),sha=sha(a),level=l,base=len(base),
                   trial=len(trial),cover=len(img),without_cover=len(z(a,l)),equal=True)

# H10. Predict capitalization from the last occurrence of a folded ASCII word.
# The residual is one byte per letter, packed into bits, with no external lexicon.
words=re.compile(b'[A-Za-z]+')
def case(a,decode=False,memory=True):
    if decode:
        check(a[:4]==b'CS01');memory=bool(a[4])
        length=U.unpack_from(a,5)[0];mask=a[9+length:];a=a[9:9+length]
    else:mask=bytearray()
    last={};pos=0;out=bytearray(a.lower())
    for word in words.finditer(a):
        s=word.group().lower();key=last.get(s,0);new=0
        for j in range(len(s)):
            if not j:bit=key&1
            else:bit=(key>>1)&1
            if decode:
                up=bit^((mask[pos//8]>>(pos%8))&1)
                if up:out[word.start()+j]-=32
            else:
                up=int(a[word.start()+j]<97)
                if not pos%8:mask.append(0)
                mask[-1]|=(bit^up)<<(pos%8)
            if j<2:new|=up<<j
            pos+=1
        if memory and len(s)<=48:
            if len(last)>=65536:last.clear()
            last[s]=new
    if decode:return bytes(out)
    return b'CS01'+bytes([memory])+U.pack(len(out))+out+mask

# H11. Lexical stack predictor for exact closing tags only.
# No XML parser, no entity resolution. Noncanonical syntax stays literal.
token=re.compile(rb'</>|<(/?)([A-Za-z_][A-Za-z0-9._:-]*)(?:[ \t\r\n][^<>]{0,2048})?/?>')
def markup(a,reverse=False):
    if reverse:
        check(a[:4]==b'XM01');a=a[4:]
    else:check(b'</>' not in a)
    stack=[]
    def visit(m):
        raw=m.group()
        if raw==b'</>':
            check(reverse and stack)
            return b'</'+stack.pop()+b'>'
        name=m[2]
        if m[1]:
            if stack and name==stack[-1]:
                stack.pop()
                if not reverse and raw==b'</'+name+b'>':return b'</>'
            else:stack.clear()
        elif not raw.endswith(b'/>'):
            if len(stack)>=256:stack.clear()
            stack.append(name)
        return raw
    return (b'' if reverse else b'XM01')+token.sub(visit,a)

# H12. Absolute target normalization only for frequent targets.
# Byte filter for compression, not a disassembler. Eligibility bits cost space.
calls=re.compile(rb'[\xe8\xe9]....',re.S)
def branch(a,threshold):
    from collections import Counter
    freq=Counter((U.unpack_from(a,m.start()+1)[0]+m.end())&0xffffffff for m in calls.finditer(a))
    out=bytearray(a);mask=bytearray();converted=0
    for j,m in enumerate(calls.finditer(a)):
        addr=(U.unpack_from(a,m.start()+1)[0]+m.end())&0xffffffff
        if threshold>1 and j%8==0:mask.append(0)
        if freq[addr]>=threshold:
            converted+=1;U.pack_into(out,m.start()+1,addr)
            if threshold>1:mask[-1]|=1<<(j%8)
    return b'BC01'+U.pack(len(mask))+mask+out,converted
def unbranch(b):
    check(b[:4]==b'BC01')
    n=U.unpack_from(b,4)[0];mask=b[8:8+n];a=bytearray(b[8+n:])
    for j,m in enumerate(calls.finditer(a)):
        if not n or mask[j//8]&(1<<(j%8)):
            U.pack_into(a,m.start()+1,(U.unpack_from(a,m.start()+1)[0]-m.end())&0xffffffff)
    return bytes(a)

def corpus(name):
    group,f=name.split('/')
    a=(ROOT/name).read_bytes()
    check(sha(a)==MANIFEST[group][f]['sha256'])
    return a
def main():
    report(environment=dict(python=sys.version.split()[0],zlib=zlib.ZLIB_RUNTIME_VERSION,zstandard=zs.__version__,zstd=zs.ZSTD_VERSION))
    if 7 in IDS:
        for name in ['can.zip','second.zip','paq.zip','zpaq.zip','paq8l.zip']:
            a=(ROOT/name).read_bytes();b,meta=lift(a)
            pair('H7',name,a,b,unlift,**meta)
    if 8 in IDS:
        for name in ['silesia/xml','silesia/samba','silesia/mozilla']:
            a=corpus(name)
            for variant in ['ext','content']:
                b,n=reorder(a,variant)
                pair('H8-'+variant,name,a,b,unreorder,entries=n)
    if 9 in IDS:covers()
    if 10 in IDS:
        for name in ['canterbury/alice29.txt','calgary/book1','calgary/news','calgary/bib','silesia/dickens']:
            a=corpus(name)
            for remember in [False,True]:
                pair('H10-'+('last' if remember else 'plain'),name,a,case(a,memory=remember),lambda b:case(b,True))
    if 11 in IDS:
        for name in ['silesia/xml','canterbury/cp.html','canterbury/lcet10.txt','enwik8/enwik8']:
            a=corpus(name) if not name.startswith('enwik8') else (ROOT/'enwik8').read_bytes()[:8000000]
            if name.startswith('enwik8'):name='enwik8-first-8MB'
            b=markup(a)
            pair('H11',name,a,b,lambda b:markup(b,True),tags=b.count(b'</>'))
    if 12 in IDS:
        for name in ['silesia/ooffice','silesia/mozilla','calgary/obj2','canterbury/sum']:
            a=corpus(name)
            for t in (1,3):
                b,hits=branch(a,t)
                pair('H12-'+str(t),name,a,b,unbranch,converted=hits)
if __name__=='__main__':
    ROOT=Path(sys.argv[1])
    MANIFEST=json.loads((PROJECT/'lab/manifest.json').read_text())
    LEVELS=list(map(int,os.getenv('LEVELS','3,9').split(',')))
    IDS=set(map(int,sys.argv[2:])) or set(range(7,13))
    main()
