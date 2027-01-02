"""Offline checks for the pinned 0.5 release. Does not execute any codec by default."""
import argparse, hashlib, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
META = json.loads((HERE / 'snapshots.json').read_text(encoding='utf-8'))
BASE = '7608ebbb4a5e3f5c2cc7643118f390f5fba36c4e'

def require(test, message):
    if not test:
        raise ValueError(message)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def safe(p):
    require(p and p.isascii() and all(c.isalnum() or c in '.-/_' for c in p), 'bad filename')
    require(all(t not in ('', '.', '..', '.git') for t in p.split('/')), 'unsafe path')
    return PurePosixPath(p)

def git_oid(kind, data):
    # Reproduce Git object identifiers for interoperability, independently of git.
    return hashlib.sha1(f'{kind} {len(data)}\0'.encode() + data).digest()

def git_tree(nodes):
    body = bytearray()
    for name in sorted(nodes, key=lambda x:x + ('/' if isinstance(nodes[x],dict) else '')):
        obj = nodes[name]
        mode = '40000' if isinstance(obj,dict) else '100644'
        body.extend(f'{mode} {name}\0'.encode())
        body.extend(git_tree(obj) if isinstance(obj,dict) else obj)
    return git_oid('tree', body)

def verify():
    live = META['0.5']
    require(live['tree']==BASE and len(live['files'])==96, 'wrong baseline')
    # 0.6+ uses frozen copies for files that have changed since release 0.5.
    frozen = json.loads((HERE/'frozen.json').read_text(encoding='utf-8'))
    require(set(frozen).issubset(live['files'].values()), 'unknown frozen object')
    print('Historical snapshots only. Run node stage6-test.cjs for the current build.',flush=True)
    data = {}
    for rel, expected in live['files'].items():
        f=ROOT / safe(rel)
        require(f.resolve()==f and f.is_file(), f'missing or symlink: {rel}')
        b=frozen[expected].encode() if expected in frozen else f.read_bytes()
        require(sha(b)==expected, f'changed: {rel}')
        data[expected]=b
    for digest, text in json.loads((HERE/'historical-text.json').read_text(encoding='utf-8')).items():
        b=text.encode()
        require(sha(b)==digest and digest not in data, 'historical byte mismatch')
        data[digest]=b
    objects={key:git_oid('blob',b) for key,b in data.items()}
    for version,info in META.items():
        tree={}
        for rel,key in info['files'].items():
            parts=safe(rel).parts
            d=tree
            for part in parts[:-1]:
                d=d.setdefault(part,{})
            d[parts[-1]]=objects[key]
        require(git_tree(tree).hex()==info['tree'], f'tree mismatch: {version}')
        print(f"{version:9} {len(info['files']):3} files  {info['tree']}  OK",flush=True)
    return data

def export(data,version,dest):
    dest.mkdir(parents=True,exist_ok=False)
    for rel,key in META[version]['files'].items():
        f=dest/safe(rel)
        f.parent.mkdir(parents=True,exist_ok=True)
        with f.open('xb') as fp:
            fp.write(data[key])

def check_corpora(root):
    manifest=json.loads((ROOT/'lab/manifest.json').read_text(encoding='utf-8'))
    unique=set()
    for group,items in manifest.items():
        for name,expected in items.items():
            f=(root if group=='enwik8' else root/safe(group))/safe(name)
            require(f.stat().st_size==expected['size'] and sha(f.read_bytes())==expected['sha256'],f'corpus mismatch: {name}')
            unique.add(expected['sha256'])
        print(group, len(items), 'verified')
    print(len(unique),'distinct files')

def smoke(data):
    node=shutil.which('node')
    require(node and Path(node).is_absolute(),'Node.js 24 required')
    env=dict(os.environ,PYTHONDONTWRITEBYTECODE='1',PYTHONUTF8='1')
    def run(*cmd):
        print('>',Path(cmd[0]).name,*cmd[1:],flush=True)
        subprocess.run(cmd,cwd=dst,env=env,check=True)
    with tempfile.TemporaryDirectory() as td:
        dst=Path(td)/'source'
        export(data,'0.5',dst)
        run(node,'--version')
        run(node,'build.cjs')
        require(sha((dst/'NeuroPixel.html').read_bytes())==META['0.5']['files']['NeuroPixel.html'],'HTML mismatch')
        result=subprocess.check_output([sys.executable,'lab/summary.py'],cwd=dst,env=env)
        require(result.replace(b'\r\n',b'\n')==(dst/'RESULTS.md').read_bytes(),'0.2 summary mismatch')
        print('HTML and RESULTS.md match',flush=True)
        for test in ['test.cjs','stage3-test.cjs','stage4-test.cjs','stage5-test.cjs','worker-test.cjs','lab/check-stage4.cjs','lab/check-stage5.cjs']:
            run(node,test)
        run(node,'lab/versions.cjs','.','DEDUP','check.png')
        require(sha((dst/'check.png').read_bytes())==META['0.5']['files']['Demo-DEDUP-100MB.png'],'demo mismatch')
        print('Smoke test PASS, DEDUP demo reproduced byte for byte',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export',nargs=2,metavar=('VERSION','NEW_DIRECTORY'))
    parser.add_argument('--corpora',type=Path)
    parser.add_argument('--smoke',action='store_true',help='Execute release tests in a temporary directory after reviewing source')
    args=parser.parse_args()
    buf=verify()
    if args.export:
        rev,target=args.export
        require(rev in META,'unknown version')
        export(buf,rev,Path(target))
    if args.corpora:
        check_corpora(args.corpora)
    if args.smoke:
        smoke(buf)
