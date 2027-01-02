"""H7 + H9. Generated Pandoc documents only. No user-supplied ZIP inputs."""
import os, subprocess, sys
from pathlib import Path
from tempfile import TemporaryDirectory
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'ideas'))
import cover, demo, study as st

def trial(name, doc, img, different):
    direct=st.wrap(img,doc,0,9)
    st.check(st.restore(direct)==doc)
    try:
        combined=cover.pack(img,doc)
    except ValueError as exc:
        if 'no exact reusable' not in str(exc):
            raise
        combined=None
    if different:
        st.check(combined is None)
    if combined is not None:
        st.check(cover.unpack(combined)==doc and cover.split(combined)[0]==img)
    use=combined is not None and len(combined)<len(direct)
    result=combined if use else direct
    st.check((cover.unpack if use else st.restore)(result)==doc)
    st.report(file=name,modified_cover=different,n=len(doc),sha256=st.sha(doc),cover=len(img),
              direct_png=len(direct),recipe_png=len(combined) if combined else None,
              chosen='recipe' if use else 'direct',total=len(result),equal=True,
              pandoc=version,zlib=cover.zlib.ZLIB_RUNTIME_VERSION,zstandard=st.zs.__version__)

if __name__=='__main__':
    img=(st.PROJECT/'lake.png').read_bytes()
    # A PNG comment changes bytes, without touching image pixels.
    alt=img[:-12]+cover.record(b'tEXt',b'Comment\0NeuroPixel')+img[-12:]
    version=subprocess.check_output(['pandoc','--version'],text=True).splitlines()[0]
    with TemporaryDirectory() as td:
        tmp=Path(td)
        (tmp/'lake.png').write_bytes(img)
        for fmt in ('docx','odt','pptx'):
            name='demo.'+fmt
            subprocess.run(['pandoc','-f','markdown','-t',fmt,'-o',name],cwd=tmp,
                           input=demo.TEXT.encode(),check=True,
                           env=dict(os.environ,SOURCE_DATE_EPOCH='1704067200',TZ='UTC'))
            for different,photo in enumerate((img,alt)):
                trial(name,(tmp/name).read_bytes(),photo,bool(different))
