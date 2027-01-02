"""Research demo for one illustrated DOCX. Do not feed untrusted archives.
Pack a document with a byte-identical embedded PNG or restore to a NEW file.
Python 3.10+ standard library. Pixel data is never decoded or re-encoded.
"""
import argparse, hashlib, io, json, struct, zipfile, zlib
from pathlib import Path

SIG=bytes.fromhex('89504e470d0a1a0a')
TAG=b'npRC'
LIMIT=32_000_000
HEADER=struct.Struct('>4sBIII32s32s')
def require(test):
    if not test: raise ValueError('unsupported file, changed bytes or incompatible DEFLATE')
def digest(data): return hashlib.sha256(data).digest()
def record(tag,data):
    return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
def split(data):
    require(len(data)<=LIMIT and data.startswith(SIG))
    i=8;custom=None;seen=False
    while i+12<=len(data):
        n=struct.unpack_from('>I',data,i)[0]
        end=i+n+12
        require(end<=len(data))
        tag=data[i+4:i+8];body=data[i+8:end-4]
        require(record(tag,body)==data[i:end])
        if i==8: require(tag==b'IHDR' and n==13)
        if tag==b'IDAT':seen=True
        if tag==TAG:
            require(custom is None and end==len(data)-12)
            custom=body
        if tag==b'IEND':
            require(n==0 and end==len(data) and seen)
            return (data if custom is None else data[:i-12-len(custom)]+data[i:]),custom
        i=end
    raise ValueError('incomplete PNG')
def compress_member(a,level):
    if not level:return a
    require(1<=level<=9)
    c=zlib.compressobj(level,zlib.DEFLATED,-15)
    return c.compress(a)+c.flush()
def pack(cover,doc):
    require(split(cover)[1] is None and len(doc)<=LIMIT)
    with zipfile.ZipFile(io.BytesIO(doc)) as z:
        for member in z.infolist():
            if member.file_size!=len(cover) or member.compress_type not in (0,8):continue
            i=member.header_offset
            start=i+30+sum(struct.unpack_from('<HH',doc,i+26))
            end=start+member.compress_size
            require(end<=len(doc))
            for level in ([0] if not member.compress_type else [6,9,1,2,3,4,5,7,8]):
                if compress_member(cover,level)!=doc[start:end]:continue
                rest=doc[:start]+doc[end:]
                h=HEADER.pack(b'NPV1',level,start,len(rest),len(doc),digest(doc),digest(cover))
                data=cover[:-12]+record(TAG,h+zlib.compress(rest,9))+cover[-12:]
                require(len(data)<=LIMIT and unpack(data)==doc)
                return data
    raise ValueError('no exact reusable PNG member and DEFLATE recipe')
def unpack(data):
    cover,extra=split(data)
    require(extra is not None and len(extra)>HEADER.size)
    magic,level,pos,size,total,docsha,imgsha=HEADER.unpack_from(extra)
    require(magic==b'NPV1' and pos<=size<=total<=LIMIT and digest(cover)==imgsha)
    d=zlib.decompressobj()
    rest=d.decompress(extra[HEADER.size:],size+1)
    require(d.eof and not d.unused_data and not d.unconsumed_tail and len(rest)==size)
    doc=rest[:pos]+compress_member(cover,level)+rest[pos:]
    require(len(doc)==total and digest(doc)==docsha)
    return doc
def read(p):
    require(p.is_file() and p.stat().st_size<=LIMIT)
    return p.read_bytes()
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--cover',type=Path,help='pack mode only, original embedded PNG')
    a=parser.parse_args()
    src=read(a.input)
    result=pack(read(a.cover),src) if a.cover else unpack(src)
    with a.output.open('xb') as f:f.write(result)
    print(json.dumps(dict(output_bytes=len(result),sha256=digest(result).hex(),zlib=zlib.ZLIB_RUNTIME_VERSION)))
