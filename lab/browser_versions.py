"""Decode the 100 MB DEDUP demo using the offline HTML and verify the download."""
from hashlib import sha256
from pathlib import Path
import tempfile, sys
from playwright.sync_api import sync_playwright
base = Path(__file__).resolve().parents[1]
demo = Path(sys.argv[2]) if len(sys.argv)>2 else base/'Demo-DEDUP-100MB.png'
with sync_playwright() as pw, tempfile.TemporaryDirectory() as work:
    browser = pw.chromium.launch(executable_path=sys.argv[1] if len(sys.argv)>1 else None)
    page = browser.new_page(accept_downloads=True,viewport={'width':390,'height':844})
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto((base/'NeuroPixel.html').as_uri())
    page.click('#open')
    page.set_input_files('#src',demo)
    page.click('#go')
    page.wait_for_selector('#save:visible',timeout=120000)
    assert 'DEDUP' in page.inner_text('#state')
    page.click('#duplicates summary')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert '26783' in ''.join(page.inner_text('#changes').split())
    with page.expect_download() as grab:
        page.click('#save')
    out = Path(work)/'versions.bin'
    grab.value.save_as(out)
    assert out.stat().st_size==100000000
    assert sha256(out.read_bytes()).hexdigest()=='5117d8b64aca949cfcad606b3f854f724fd9184cf7a2bcb773bbc66199cd8caf'
    assert not errors,errors
    print('Browser DEDUP 100 MB PASS',browser.version)
    browser.close()
