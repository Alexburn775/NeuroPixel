"""Optional UI smoke tests. python browser_test.py [path-to-chromium]"""
from pathlib import Path
import hashlib,tempfile,sys
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
with sync_playwright() as pw, tempfile.TemporaryDirectory() as work:
    b=pw.chromium.launch(executable_path=sys.argv[1] if len(sys.argv)>1 else None,headless=True)
    p=b.new_page(accept_downloads=True)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto((base/'NeuroPixel.html').as_uri())
    original=('Данные 01 передаются без потерь.\n'*500).encode()
    src=Path(work)/'пример.txt'
    src.write_bytes(original)
    def save(name):
        p.wait_for_selector('#save:visible', timeout=20000)
        with p.expect_download() as grab: p.click('#save')
        grab.value.save_as(name)
    for width in [390,1280]:
        p.set_viewport_size(dict(width=width,height=820))
        for mode in ['NP1','NP1-M','NP2','PCE','AUTO','MAX','MIX','DEDUP']:
            original=(b''.join(f'{i},sensor=04,voltage={i%31}.0\r\n'.encode() for i in range(600))
                      if mode in ('PCE','AUTO') else ('Привет, мир! '*500).encode())
            src.write_bytes(original)
            for photo in [True,False]:
                p.click('#pack'); p.select_option('#method',mode)
                p.set_input_files('#src',src)
                if photo: p.set_input_files('#cover',base/'lake.png')
                p.click('#go')
                f=Path(work)/('a.png' if photo else 'a.npa')
                save(f)
                assert 'побайтовое сравнение пройдено' in p.inner_text('#state')
                if mode not in ('MAX','AUTO'): assert mode+' ·' in p.inner_text('#state')
                if mode=='MIX':
                    p.click('#summary')
                    assert p.locator('#segments div').count()>=1
                if mode=='DEDUP':
                    p.click('#duplicates summary')
                    assert p.locator('#totals div').count()==3
                assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
                p.click('#open');p.set_input_files('#src',f);p.click('#go')
                out=Path(work)/'out'
                save(out)
                assert original==out.read_bytes()
                if mode=='MIX': assert p.is_visible('#parts')
                print('pass',width,mode,f.suffix,flush=True)
    # Browser decodes the exact mixed NPA emitted by the Node.js CLI.
    p.set_viewport_size(dict(width=390,height=844))
    p.click('#open');p.set_input_files('#src',base/'Demo-MIX.npa');p.click('#go')
    sample=Path(work)/'mixed.bin'
    save(sample)
    assert hashlib.sha256(sample.read_bytes()).hexdigest()=='8055e15fb3f4152e509c0f653d62c7f35728a6174ebabb015be813bc32e4263c'
    p.click('#summary')
    assert p.locator('#segments div').count()==4 and 'REF #2' in p.inner_text('#segments')
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    print('Node to browser demo PASS')
    p.click('#open');p.set_input_files('#src',base/'Demo-DEDUP.npa');p.click('#go')
    sample=Path(work)/'splice.bin'
    save(sample)
    assert hashlib.sha256(sample.read_bytes()).hexdigest()=='5ea4e842b77d795c41a0c5be21d408b0790a231bd6b58b3ef347d1fcf55b0f38'
    p.click('#duplicates summary')
    assert '263' in p.inner_text('#changes') and not p.is_visible('#parts')
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    print('DEDUP demo PASS')
    p.click('#open');p.set_input_files('#src',base/'lake.png');p.click('#go')
    p.wait_for_selector('#state.error')
    assert not p.is_visible('#save')
    assert not errors, errors
    print('Chromium', b.version, 'clean image rejected, no page errors')
    b.close()
