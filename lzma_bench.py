"""Measure XZ/LZMA2 using only Python's standard library."""
import lzma,sys,time,pathlib
for f in map(pathlib.Path,sys.argv[1:]):
    data=f.read_bytes()
    start=time.perf_counter()
    payload=lzma.compress(data,preset=6)
    middle=time.perf_counter()
    check=lzma.decompress(payload)
    end=time.perf_counter()
    if data!=check: raise ValueError('Round trip failed')
    print(f.name,len(data),'XZ-LZMA2-6',len(payload),round(middle-start,4),round(end-middle,4),'PASS',sep='\t',flush=True)
