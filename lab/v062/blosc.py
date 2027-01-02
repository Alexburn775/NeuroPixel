"""Secondary control using the installed C-Blosc 1 library. No data downloads."""
import ctypes as c
from ctypes.util import find_library
from pathlib import Path
import sys, json, hashlib
lib=c.CDLL(find_library('blosc') or 'libblosc.so.1')
I,N,P,S=c.c_int,c.c_size_t,c.c_void_p,c.c_char_p
lib.blosc_get_version_string.restype=S
lib.blosc_list_compressors.restype=S
lib.blosc_compress_ctx.argtypes=[I,I,N,N,P,P,N,S,N,I]
lib.blosc_decompress_ctx.argtypes=[P,P,N,I]
if b'zstd' not in lib.blosc_list_compressors().split(b','):
    raise RuntimeError('Blosc with Zstd required')
def size(a,step,mode):
    buf=c.create_string_buffer(len(a)+16)
    n=lib.blosc_compress_ctx(9,mode,step,len(a),a,buf,len(buf),b'zstd',0,1)
    if n<=0:raise ValueError(n)
    out=c.create_string_buffer(len(a))
    if lib.blosc_decompress_ctx(buf,out,len(out),1)!=len(a) or out.raw!=a:
        raise ValueError('mismatch')
    return n
for row in map(json.loads,Path(__file__).with_name('paired.jsonl').read_text().splitlines()):
    a=(Path(sys.argv[1])/row['file']).read_bytes()
    if hashlib.sha256(a).hexdigest()!=row['sha']:raise ValueError('input changed')
    candidates=sorted({1,2,3,4,8,16,row['step'] or 1})
    scores={f'{s}/{m}':size(a,s,m) for s in candidates for m in range(3)}
    best=min(scores,key=scores.get)
    print(json.dumps(dict(file=row['file'],sha=row['sha'],scores=scores,best=best,
        bytes=scores[best],version=lib.blosc_get_version_string().decode(),equal=True)),flush=True)
