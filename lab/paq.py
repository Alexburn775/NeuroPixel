"""Use an independently installed PAQ8L executable. One archive per file."""
import json,sys,tempfile,time,shutil,hashlib,subprocess
from pathlib import Path
prog=Path(sys.argv[1]).resolve(strict=True)
for path in map(Path,sys.argv[2:]):
    with tempfile.TemporaryDirectory() as d:
        src=Path(d)/path.name
        shutil.copyfile(path,src)
        archive=Path(str(src)+'.paq8l')
        out=Path(d)/'restored'
        out.mkdir()
        def run(*args):
            subprocess.run([str(prog),*args],cwd=d,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
        a=time.perf_counter()
        run('-5',src.name)
        b=time.perf_counter()
        run('-d',archive.name,out.name)
        c=time.perf_counter()
        raw=src.read_bytes()
        if raw!=(out/src.name).read_bytes():raise ValueError(src.name)
        print(json.dumps(dict(file=src.name,codec='PAQ8L-5',n=len(raw),m=archive.stat().st_size,enc=round(b-a,6),dec=round(c-b,6),sha=hashlib.sha256(raw).hexdigest(),match=True)),flush=True)
