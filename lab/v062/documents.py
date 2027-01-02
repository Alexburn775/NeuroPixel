"""Five producers, six controlled cases each. No original documents leave temp storage."""
import json, os, subprocess, sys, tempfile, zlib
from pathlib import Path
import docx, pptx, xlsxwriter
import shared as s
HERE=Path(__file__).resolve().parent

def write(kind,img,label,tmp):
    # All source files are new, generated locally for this experiment.
    image=tmp/'photo.png'
    if img:image.write_bytes(img)
    dst=tmp/('sample.'+kind.split('-')[-1])
    if kind=='python-docx':
        doc=docx.Document()
        doc.add_heading(label,level=1)
        if img:doc.add_picture(str(image),width=docx.shared.Inches(4))
        doc.save(dst)
        version=docx.__version__
    elif kind=='python-pptx':
        prs=pptx.Presentation()
        slide=prs.slides.add_slide(prs.slide_layouts[5])
        slide.shapes.title.text=label
        if img:slide.shapes.add_picture(str(image),1000000,1500000,width=4000000)
        prs.save(dst)
        version=pptx.__version__
    elif kind=='writer-xlsx':
        with xlsxwriter.Workbook(str(dst)) as wb:
            page=wb.add_worksheet()
            page.write('A1',label)
            if img:page.insert_image('B2',str(image))
        version=xlsxwriter.__version__
    else:
        body='# '+label+('\n\n![Photo](photo.png)' if img else '')
        subprocess.run(['pandoc','-f','markdown','-t',dst.suffix[1:],'-o',dst.name],cwd=tmp,
            input=body.encode(),check=True,env=dict(os.environ,SOURCE_DATE_EPOCH='1704067200',TZ='UTC'))
        version=subprocess.check_output(['pandoc','--version'],text=True).splitlines()[0]
    return dst.read_bytes(),version

def run():
    base=(HERE.parents[1]/'lake.png').read_bytes()
    text=base[:-12]+s.record(b'tEXt',b'Comment\0NeuroPixel 0.6.2')+base[-12:]
    data,_=s.describe(base)
    spans=[(a,b) for t,a,b in s.parse(base) if t==b'IDAT']
    pre,post=base[:spans[0][0]],base[spans[-1][1]:]
    rechunk=pre+b''.join(s.record(b'IDAT',data[i:i+50000]) for i in range(0,len(data),50000))+post
    # Change the IDAT compression only. The original scanline bytes are preserved.
    other=zlib.compress(zlib.decompress(data),1)
    s.check(other!=data and zlib.decompress(other)==zlib.decompress(data))
    recompressed=pre+s.record(b'IDAT',other)+post
    cases=[('same',base,base),('cover-comment',text,base),('inside-comment',base,text),
           ('rechunk',base,rechunk),('recompressed',base,recompressed),('no-picture',base,None)]
    for kind in ['python-docx','python-pptx','writer-xlsx','pandoc-odt','pandoc-docx']:
        for name,photo,img in cases:
            with tempfile.TemporaryDirectory() as td:
                tmp=Path(td)
                doc,version=write(kind,img,kind+' / '+name,tmp)
                packet,info=s.pack(photo,doc)
                src=tmp/'packed.png'
                src.write_bytes(packet)
                out=tmp/'recovered'
                digest=subprocess.check_output(['node',str(HERE/'restore.cjs'),str(src),str(out)],text=True).strip()
                s.check(out.read_bytes()==doc and digest==s.sha(doc).hex())
                subprocess.run(['node',str(HERE/'web-test.cjs'),str(src),str(out)],check=True,stdout=subprocess.DEVNULL)
                print(json.dumps(dict(producer=kind,version=version,case=name,doc=len(doc),
                    sha=digest,png_sha=s.sha(packet).hex(),photo=len(photo),**info,
                    python=sys.version.split()[0],zlib=zlib.ZLIB_RUNTIME_VERSION,
                    node=subprocess.check_output(['node','--version'],text=True).strip(),web_scripts_in_node=True,equal=True)),flush=True)
if __name__=='__main__':run()
