"""Generate the test DOCX using Pandoc and embed it. Both outputs must be new."""
import os, subprocess, sys
from pathlib import Path
from shared import pack,check,sha
ROOT=Path(__file__).resolve().parents[2]
TEXT="""# NeuroPixel · Документ из фотографии

Эта фотография одновременно служит обложкой PNG и иллюстрацией в документе Word.

![Озеро · исходная фотография из проекта](lake.png)

## Как восстановился этот файл

В дополнительном блоке PNG хранятся текст, оформление и инструкции по сборке документа. Декодер берёт байты фотографии из самого PNG. Он воспроизводит исходные коды ZIP и сверяет SHA-256 документа.

Пример создан для опыта с общей иллюстрацией. Если пересохранить PNG, вложение может исчезнуть. Данные не зашифрованы.
"""
if __name__=='__main__':
    dest=Path(sys.argv[1])
    dest.mkdir(parents=True,exist_ok=False)
    doc=subprocess.check_output(['pandoc','-f','markdown','-t','docx'],input=TEXT.encode(),
         cwd=ROOT,env=dict(os.environ,SOURCE_DATE_EPOCH='1704067200',TZ='UTC'))
    data,info=pack((ROOT/'lake.png').read_bytes(),doc)
    check(info['mode']==1)
    (dest/'reference.docx').write_bytes(doc)
    (dest/'Demo-Word.png').write_bytes(data)
    print(info,sha(doc).hex(),sha(data).hex())
