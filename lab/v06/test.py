"""Current application tests and offline bidirectional NPA compatibility."""
from pathlib import Path
import subprocess as sp
import sys,tempfile,csv,io
root=Path(__file__).resolve().parents[2]
def run(*cmd):
    print('>',Path(cmd[0]).name,*cmd[1:],flush=True)
    sp.run(cmd,cwd=root,check=True)
with tempfile.TemporaryDirectory() as td:
    old=Path(td)/'source'
    run(sys.executable,'-B','audit/0.5/verify.py','--export','0.5',str(old))
    raw=sp.check_output([sys.executable,'-B','audit/0.5/measurements.py'],cwd=root)
    rows=list(csv.DictReader(io.StringIO(raw.decode())))
    photos=[r for r in rows if r['series']=='controls' and r['input']=='photos']
    if len(rows)!=669 or len(photos)!=4 or not all('without NPA' in r['note'] for r in photos):
        raise ValueError('bad CSV scope')
    html=(root/'NeuroPixel.html').read_bytes()
    run('node','--version')
    run('node','build.cjs')
    if html!=(root/'NeuroPixel.html').read_bytes():raise ValueError('rebuild HTML')
    run('node','stage6-test.cjs',str(old))
    for f in ('test','match2-test','planes-test','folder-test','d5split-test','stage3-test','stage4-test','stage5-test','worker-test','lab/check-stage4','lab/check-stage5'):
        run('node',f+'.cjs')
    if '--full' in sys.argv:run('node','worker-test.cjs','--full')
    print('PASS 0.6.1',flush=True)
