"""Warm-cache upgrade through the actual preview HTTP handler."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.preview import PreviewHandler


class LegacyHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=3600' if self.path.startswith('/static/') else 'no-store')
        super().end_headers()


HTML = '''<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'">
<link rel="stylesheet" href="static/charts.css"><script defer src="static/charts.js"></script>
</head><body><p id="output"></p></body></html>'''
JS = '''document.querySelector('#output').textContent = 'OLD';
fetch('examples/test.json', {cache: 'no-store'}).then(r => r.json()).then(v => {
  document.querySelector('#output').dataset.fixture = v.label;
});'''


def main():
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root/'static').mkdir()
        (root/'examples').mkdir()
        (root/'playground.html').write_text(HTML, encoding='utf-8')
        js, css, fixture = (root/'static/charts.js', root/'static/charts.css', root/'examples/test.json')
        js.write_text(JS, encoding='utf-8')
        css.write_text('#output{color:rgb(111,0,0)}', encoding='utf-8')
        fixture.write_text('{"label":"OLD"}', encoding='utf-8')
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(LegacyHandler, directory=root))
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'), args=['--no-sandbox'])
                page = browser.new_page()
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.add_init_script("window.violations=[]; document.addEventListener('securitypolicyviolation', e=>violations.push(e.violatedDirective));")
                url = f'http://127.0.0.1:{server.server_port}/playground.html'
                page.goto(url)
                page.wait_for_function("document.querySelector('#output').dataset.fixture==='OLD'")
                assert page.locator('#output').text_content() == 'OLD'
                assert page.locator('#output').evaluate('(el)=>getComputedStyle(el).color') == 'rgb(111, 0, 0)'
                assert page.locator('script').get_attribute('src') == 'static/charts.js'
                for path, old, new in ((js,'OLD','NEW'),(css,'111','222'),(fixture,'OLD','NEW')):
                    stamp = path.stat()
                    path.write_text(path.read_text(encoding='utf-8').replace(old,new), encoding='utf-8')
                    os.utime(path, ns=(stamp.st_atime_ns,stamp.st_mtime_ns))
                    assert path.stat().st_size == stamp.st_size
                server.RequestHandlerClass = partial(PreviewHandler, directory=root)
                page.goto('about:blank')
                response = page.goto(url)
                assert response.headers['cache-control'] == 'no-store'
                page.wait_for_function("document.querySelector('#output').dataset.fixture==='NEW'")
                assert page.locator('#output').text_content() == 'NEW'
                assert page.locator('#output').evaluate('(el)=>getComputedStyle(el).color') == 'rgb(222, 0, 0)'
                assert '?v=' in page.locator('script').get_attribute('src')
                assert '?v=' in page.locator('link').get_attribute('href')
                assert not errors and not page.evaluate('violations'), (errors,page.evaluate('violations'))
                browser.close()
        finally:
            server.shutdown()
            server.server_close()
            worker.join()
    print('Preview warm-cache upgrade: PASS (HTTP, CSP, JS, CSS and fixtures)')


if __name__ == '__main__':
    main()
