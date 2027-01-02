"""Generate a fresh DOCX with Pandoc, compare and verify. No external files fetched."""
import json, os, subprocess, sys
from pathlib import Path
import cover
import study as st
from tempfile import TemporaryDirectory

TEXT="""# NeuroPixel · Опыт с общей фотографией

Этот документ восстановлен из PNG. В документе и на обложке используется одна фотография. При упаковке программа нашла её в Word, подобрала параметры повторного сжатия и проверила совпадение всех байтов.

![Озеро. Исходная иллюстрация NeuroPixel](lake.png)

## Что проверяет демонстрация

Хранится одна видимая копия фотографии. Для восстановления документа нужны также его текст, оформление, служебные данные и параметры сжатия. Они записаны в дополнительный блок PNG.

Этот способ применим, когда документ содержит ту же фотографию. При пересохранении PNG редактор может удалить вложение. Контрольная сумма позволяет проверить восстановленные байты, но не удостоверяет автора.
"""
def demo(dest):
    src=(st.PROJECT/'lake.png').read_bytes()
    with TemporaryDirectory() as td:
        tmp=Path(td)
        (tmp/'lake.png').write_bytes(src)
        subprocess.run(['pandoc','-f','markdown','-t','docx','-o','test.docx'],cwd=tmp,
              input=TEXT.encode(),env=dict(os.environ,SOURCE_DATE_EPOCH='1704067200',TZ='UTC'),check=True)
        a=(tmp/'test.docx').read_bytes()
    b=cover.pack(src,a)
    st.check(cover.unpack(b)==a and cover.split(b)[0]==src)
    for bad in (b[:-1],src,b[:200]+bytes([b[200]^1])+b[201:]):
        try:cover.unpack(bad)
        except ValueError:continue
        raise AssertionError('not rejected')
    extra=cover.split(b)[1]
    h=cover.HEADER.unpack_from(extra)
    control=src[:-12]+cover.record(cover.TAG,bytes(cover.HEADER.size)+st.zlib.compress(a,9))+src[-12:]
    st.check(st.zlib.decompress(cover.split(control)[1][cover.HEADER.size:])==a)
    # Same framing, no media reuse. Also give direct Zstandard-9 with the whole PNG.
    info=dict(doc=len(a),doc_sha=st.sha(a),cover=len(src),png=len(b),png_sha=st.sha(b),
       extra=len(b)-len(src),direct_zlib_png=len(control),direct_zstd9_png=len(st.wrap(src,a,0,9)),
       doc_without_cover_zstd9=len(st.z(a,9)),recipe=h[1],reused_compressed=len(a)-h[3],
       equal=True,cover_equal=True,rejected=3)
    print(json.dumps(info))
    if dest:
        dest=Path(dest);dest.mkdir(exist_ok=True,parents=True)
        (dest/'NeuroPixel-Demo.png').write_bytes(b)
        (dest/'Reference.docx').write_bytes(a)
if __name__=='__main__':demo(sys.argv[1] if len(sys.argv)>1 else None)
