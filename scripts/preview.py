"""Serve the fixture gallery with fingerprinted asset URLs."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
ASSET = re.compile(r'((?:src|href)=")(static/[a-z0-9-]+\.(?:js|css))(")')


def gallery_html(root):
    html = (root / 'playground.html').read_text(encoding='utf-8')

    def fingerprint(match):
        prefix, path, suffix = match.groups()
        digest = sha256((root / path).read_bytes()).hexdigest()
        return f'{prefix}{path}?v={digest}{suffix}'

    return ASSET.sub(fingerprint, html).encode('utf-8')


class PreviewHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Development files can change without a release or a new mtime.
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def send_head(self):
        if self.path.partition('?')[0] != '/playground.html':
            # SimpleHTTPRequestHandler otherwise permits mtime-based 304s.
            del self.headers['If-Modified-Since']
            return super().send_head()
        try:
            data = gallery_html(Path(self.directory))
        except OSError:
            self.send_error(404, 'Gallery resource unavailable')
            return None
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        return BytesIO(data)


def main():
    with ThreadingHTTPServer(('127.0.0.1', 8097),
                             partial(PreviewHandler, directory=ROOT)) as server:
        print('http://127.0.0.1:8097/playground.html', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
