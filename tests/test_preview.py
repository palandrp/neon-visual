"""Cache keys follow file content, independent of release metadata and mtime."""
from functools import partial
from hashlib import sha256
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest

from scripts.preview import ASSET, PreviewHandler, gallery_html


class QuietHandler(PreviewHandler):
    def log_message(self, *_):
        pass


class PreviewTests(unittest.TestCase):
    def test_fingerprints(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'static').mkdir()
            js = root / 'static/charts.js'
            css = root / 'static/charts.css'
            js.write_bytes(b'old')
            css.write_bytes(b'css')
            (root / 'playground.html').write_text(
                '<link rel="stylesheet" href="static/charts.css">'
                '<script defer src="static/charts.js"></script>', encoding='utf-8')
            before = gallery_html(root)
            self.assertIn(b'static/charts.js?v=' + sha256(b'old').hexdigest().encode(), before)
            self.assertIn(b'static/charts.css?v=' + sha256(b'css').hexdigest().encode(), before)
            self.assertEqual(before, gallery_html(root))
            stamp = js.stat()
            js.write_bytes(b'new')
            os.utime(js, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
            self.assertEqual(stamp.st_size, js.stat().st_size)
            self.assertEqual(stamp.st_mtime_ns, js.stat().st_mtime_ns)
            self.assertEqual(gallery_html(root), before.replace(
                sha256(b'old').hexdigest().encode(), sha256(b'new').hexdigest().encode()))
            css.unlink()
            with self.assertRaises(FileNotFoundError):
                gallery_html(root)

    def test_all_gallery_assets(self):
        source = Path(__file__).resolve().parents[1] / 'playground.html'
        html = source.read_text(encoding='utf-8')
        # Match the literal browser references independently of the server regex.
        paths = re.findall(r'(?:src|href)="(static/[^"?]+)"', html)
        self.assertTrue(paths)
        self.assertEqual(len(paths), len(ASSET.findall(html)))
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'static').mkdir()
            (root / 'playground.html').write_text(html, encoding='utf-8')
            for path in paths:
                (root / path).write_text(path, encoding='utf-8')
            rendered = gallery_html(root).decode()
            for path in paths:
                self.assertIn(f'{path}?v={sha256(path.encode()).hexdigest()}', rendered)
            self.assertIn('Content-Security-Policy', rendered)

    def test_http_no_store_and_same_mtime(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'static').mkdir()
            (root / 'examples').mkdir()
            (root / 'playground.html').write_text('<script src="static/charts.js"></script>', encoding='utf-8')
            js = root / 'static/charts.js'
            fixture = root / 'examples/test.json'
            js.write_bytes(b'old')
            fixture.write_bytes(b'{"value":1}')
            with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=root)) as server:
                worker = threading.Thread(target=server.serve_forever, daemon=True)
                worker.start()

                def get(path, method='GET'):
                    connection = HTTPConnection('127.0.0.1', server.server_port, timeout=5)
                    try:
                        connection.request(method, path, headers={
                            'If-Modified-Since': 'Thu, 31 Dec 2099 23:59:59 GMT',
                            'If-None-Match': '"stale"',
                        })
                        response = connection.getresponse()
                        self.assertEqual(response.status, 200)
                        self.assertEqual(response.getheader('Cache-Control'), 'no-store')
                        return response.read()
                    finally:
                        connection.close()

                try:
                    old_html = get('/playground.html')
                    old_url = '/static/charts.js?v=' + sha256(b'old').hexdigest()
                    self.assertIn(old_url[1:].encode(), old_html)
                    self.assertEqual(get(old_url), b'old')
                    self.assertEqual(get('/examples/test.json'), b'{"value":1}')
                    self.assertEqual(get('/playground.html', 'HEAD'), b'')
                    for path, data in ((js, b'new'), (fixture, b'{"value":2}')):
                        stamp = path.stat()
                        path.write_bytes(data)
                        os.utime(path, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
                    new_html = get('/playground.html')
                    new_url = '/static/charts.js?v=' + sha256(b'new').hexdigest()
                    self.assertNotEqual(old_html, new_html)
                    self.assertIn(new_url[1:].encode(), new_html)
                    self.assertEqual(get(new_url), b'new')
                    self.assertEqual(get('/static/charts.js'), b'new')
                    self.assertEqual(get('/examples/test.json'), b'{"value":2}')
                finally:
                    server.shutdown()
                    worker.join()
