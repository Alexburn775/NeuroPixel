"""Reproducible, generated histories. Outputs stay outside the repository."""
import hashlib, json, sqlite3, random, sys
from pathlib import Path
from tempfile import TemporaryDirectory
root=Path(__file__).resolve().parents[2]
dest=Path(sys.argv[1])/'histories'
dest.mkdir(exist_ok=False,parents=True)

def save(name,blocks):
    data=b''.join(blocks)
    (dest/name).write_bytes(data)
    print(json.dumps(dict(file='histories/'+name,n=len(data),sizes=list(map(len,blocks)),
               sha=hashlib.sha256(data).hexdigest(),sqlite=sqlite3.sqlite_version)))

# Real project measurements, replayed into a new SQLite database with growing tables.
rows=[row for p in sorted((root/'lab').glob('stage[345]/*.jsonl')) for row in p.read_bytes().splitlines()]
with TemporaryDirectory() as td:
    path=Path(td)/'events.db'
    db=sqlite3.connect(path)
    db.execute('pragma page_size=4096')
    db.execute('create table events(id integer primary key, payload blob)')
    blocks=[]
    for i in range(10):
        with db:
            db.executemany('insert into events(payload) values (?)',[(row,) for row in rows[i::10]])
        blocks.append(path.read_bytes())
    db.close()
    save('sqlite-grow',blocks)

# Synthetic fixed-size and shifted versions with independent byte positions.
for kind in ['substitutions','splice','independent']:
    rng=random.Random(61062)
    n=1000000
    a=bytearray(rng.randbytes(n))
    blocks=[bytes(a)]
    for i in range(19):
        if kind=='independent':
            a[:]=rng.randbytes(n)
        else:
            for j in rng.sample(range(len(a)),n//4096):
                a[j]^=rng.randrange(1,256)
            if kind=='splice':
                for _ in range(8):
                    k=rng.randint(1,16)
                    j=rng.randrange(len(a)-k)
                    del a[j:j+k]
                    j=rng.randrange(len(a))
                    a[j:j]=rng.randbytes(k)
        blocks.append(bytes(a))
    save(kind,blocks)
