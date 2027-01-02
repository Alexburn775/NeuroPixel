"""Offline v0.6.2 regression tests. Python standard library and Node 24."""
import io,random,subprocess,sys,tempfile,zipfile,zlib
from pathlib import Path
import shared as s
import recipe
HERE=Path(__file__).resolve().parent
def run(*args):
    subprocess.run(args,cwd=HERE,check=True)
def reject(b):
    try:s.unpack(b)
    except ValueError:return
    raise AssertionError('bad packet accepted')
def png(extra=b''):
    hdr=s.record(b'IHDR',bytes.fromhex('00000040000000400802000000'))
    data=zlib.compress(b''.join(b'\0'+bytes([i,0,50])*64 for i in range(64)))
    return s.SIG+hdr+s.record(b'IDAT',data)+extra+s.record(b'IEND',b'')
def test():
    rng=random.Random(6062)
    trials=0
    for a in [b'',b'abc',b'12345'*30000,rng.randbytes(100000),b'alpha'*8000+rng.randbytes(1234)]:
        for strategy in [zlib.Z_DEFAULT_STRATEGY,zlib.Z_FIXED,zlib.Z_HUFFMAN_ONLY,zlib.Z_RLE]:
            for level in [0,1,6,9]:
                enc=zlib.compressobj(level,zlib.DEFLATED,-15,8,strategy)
                b=enc.compress(a)+enc.flush()
                plan=recipe.make(b,a)
                s.check(recipe.restore(a,plan,len(b))==b)
                trials+=1
    print('PASS',trials,'DEFLATE recipes',flush=True)
    photo=png()
    # High-entropy raster forces ZIP's DEFLATE writer to emit stored blocks.
    raw=b''.join(b'\0'+rng.randbytes(64*3) for _ in range(64))
    big=photo[:33]+s.record(b'IDAT',zlib.compress(raw))+photo[-12:]
    edited=big[:-12]+s.record(b'tEXt',b'note\0outside')+big[-12:]
    with tempfile.TemporaryDirectory() as td:
        tmp=Path(td)
        for compression in [zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED]:
            stream=io.BytesIO()
            with zipfile.ZipFile(stream,'w',compression=compression) as f:
                f.writestr('photo.png',big)
            doc=stream.getvalue()
            b,info=s.pack(big,doc)
            s.check(info['mode']==1 and s.unpack(b)==doc)
            different,meta=s.pack(edited,doc)
            s.check(meta['mode']==2 and s.unpack(different)==doc)
            alt=tmp/('alt'+str(compression))
            alt.write_bytes(different)
            s.check(subprocess.check_output(['node','restore.cjs',str(alt)],cwd=HERE,text=True).strip()==s.sha(doc).hex())
            src=tmp/str(compression)
            src.write_bytes(b)
            dest=tmp/(str(compression)+'.zip')
            run('node','restore.cjs',str(src),str(dest))
            s.check(dest.read_bytes()==doc)
            for bad in [b[:-1],b[1:],b+bytes(1),b[:60]+bytes([b[60]^1])+b[61:]]:
                reject(bad)
            run('node','web-test.cjs',str(alt),str(dest))
            tag,i,j=s.parse(b)[-2]
            payload=bytearray(b[i+8:j-4])
            payload[22]^=1
            invalid=b[:i]+s.record(tag,payload)+b[j:]
            reject(invalid)
            src.write_bytes(invalid)
            new=tmp/'invalid.doc'
            result=subprocess.run(['node','restore.cjs',str(src),str(new)],cwd=HERE,capture_output=True)
            s.check(result.returncode and not new.exists())
        for data in [b'',rng.randbytes(999)]:
            b,info=s.pack(photo,data)
            s.check(info['mode']==0 and s.unpack(b)==data)
        demo=HERE/'Demo-Word.png'
        doc=s.unpack(demo.read_bytes())
        s.check(s.sha(doc).hex()=='629f18c108ba99aab66cc880e66ba73bd8616ee3cf6f8c4b768042b5c4bb1b3f')
        run('node','restore.cjs',str(demo),str(tmp/'demo.docx'))
        s.check((tmp/'demo.docx').read_bytes()==doc)
        with zipfile.ZipFile(io.BytesIO(doc)) as f:
            s.check(f.testzip() is None and 'word/document.xml' in f.namelist())
        print('PASS NPX2 and DOCX',flush=True)
    run('node','build.cjs','--check')
    run('node','tests.cjs')
if __name__=='__main__':test()
