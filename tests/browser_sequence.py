"""Exercise VIS-001 in the standalone gallery over HTTP, including its CSP."""
from copy import deepcopy
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from pathlib import Path
import threading
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from neon_visual.schema import validate_tiles
NAMES = ('sequence_tcp', 'sequence_tcp.ru', 'sequence_oauth', 'sequence_oauth.ru')
VIEWPORTS = ((1920, 1080), (2048, 1152), (2560, 1440), (3840, 2160), (390, 844))


class QuietHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/favicon.ico':
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, *_):
        pass


def check_geometry(page, expected):
    assert page.locator('.ex-sequence-svg').count() == len(expected)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'page overflow'
    problems = page.evaluate('''() => {
      const errors = [];
      for (const svg of document.querySelectorAll('.ex-sequence-svg')) {
        const region = svg.closest('.ex-sequence-scroll');
        const box = svg.viewBox.baseVal;
        if (svg.getBoundingClientRect().width + 1 < box.width) errors.push('compressed SVG');
        if (region.tabIndex !== 0 || region.scrollHeight > region.clientHeight+2) errors.push('inaccessible region');
        if (region.scrollWidth > region.clientWidth+1) {
          region.scrollLeft = region.scrollWidth;
          if (region.scrollLeft + region.clientWidth < region.scrollWidth-2) errors.push('unreachable right edge');
          region.scrollLeft = 0;
        }
        for (const group of svg.querySelectorAll('.ex-sequence-participant,.ex-sequence-message,.ex-sequence-action,.ex-sequence-status')) {
          const rect = group.querySelector(':scope > rect').getBBox();
          for (const text of group.querySelectorAll(':scope > text')) {
            const b = text.getBBox();
            const font = parseFloat(getComputedStyle(text).fontSize);
            if (font < 12 || !b.width || b.x < rect.x-1 || b.y < rect.y-1 || b.x+b.width > rect.x+rect.width+1 || b.y+b.height > rect.y+rect.height+1)
              errors.push('text outside its block: '+text.textContent);
          }
          const b = group.getBBox();
          if (b.x < -1 || b.y < -1 || b.x+b.width > box.width+1 || b.y+b.height > box.height+1) errors.push('group outside viewBox');
        }
      }
      return errors;
    }''')
    assert not problems, problems
    for i, tile in enumerate(expected):
        svg = page.locator('.ex-sequence-svg').nth(i)
        messages = tile['messages']
        assert svg.locator('.ex-sequence-lifeline').count() == len(tile['participants'])
        assert svg.locator('.ex-sequence-action').count() == sum(m['kind']=='action' for m in messages)
        assert svg.locator('.ex-sequence-arrow').count() == sum(m['kind']=='message' for m in messages)
        assert svg.locator('.ex-sequence-loss').count() == sum(m.get('outcome')=='lost' for m in messages)
        assert svg.locator('.ex-sequence-arrowhead').count() == sum(m['kind']=='message' and m.get('outcome')!='lost' for m in messages)
        assert svg.locator('.ex-sequence-front').count() == sum(m.get('channel')=='front-channel' for m in messages)
        assert svg.locator('.ex-sequence-status').count() == int('status' in tile)
        assert svg.locator('.ex-sequence-participant .ex-asset-positioned').count() == sum('icon' in p for p in tile['participants'])
        desc = svg.locator('desc').text_content()
        for event in messages:
            assert event['label'] in desc
            if 'detail' in event:
                assert event['detail'] in desc


def load_offline(page, fixtures):
    # Match the existing smoke harness when loopback navigation is unavailable.
    # This mode deliberately does not exercise the gallery's CSP.
    html = (ROOT/'playground.html').read_text()
    html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', html)
    html = re.sub(r'<link rel="stylesheet" href="([^"<>]+)">',
                  lambda m: '<style>'+ (ROOT/m[1]).read_text() +'</style>', html)
    html = re.sub(r'<script defer src="[^"<>]+"></script>', '', html)
    html = html.replace('<option value="sequence_tcp">', '<option value="sequence_tcp" selected>')
    js = 'const fixtureData='+json.dumps(fixtures,ensure_ascii=True).replace('<','\\u003c')+';\n'
    js += """window.fetch = async path => {
      const key = /^examples\\/([a-z_.]+)\\.json$/.exec(path)?.[1];
      return {ok:Object.hasOwn(fixtureData,key),json:async()=>fixtureData[key]};
    };\n"""
    for name in ('visual-assets.js','diagrams.js','charts.js','renderer.js','preview.js'):
        js += (ROOT/'static'/name).read_text()+'\n'
    page.set_content(html)
    page.add_script_tag(content=js)


def main():
    offline = os.getenv('NEON_VISUAL_BROWSER_OFFLINE') == '1'
    fixtures = {n:json.loads((ROOT/f'examples/{n}.json').read_text(encoding='utf-8')) for n in NAMES}
    for doc in fixtures.values():
        validate_tiles(doc['tiles'])
    server = None if offline else ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=ROOT))
    worker = threading.Thread(target=server.serve_forever, daemon=True) if server else None
    if worker:
        worker.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            page = browser.new_page(viewport={'width':1920,'height':1080})
            errors = []
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.on('console',lambda msg: errors.append(msg.text) if msg.type=='error' else None)
            page.add_init_script("window.violations=[]; document.addEventListener('securitypolicyviolation', e=>violations.push(e.violatedDirective));")
            if offline:
                load_offline(page,fixtures)
                page.evaluate("window.violations=[]")
            else:
                page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
                assert page.locator('meta[http-equiv="Content-Security-Policy"]').count() == 1
            for name,doc in fixtures.items():
                page.select_option('#fixture',name)
                page.wait_for_function('(title)=>document.querySelector("#title").textContent===title && document.querySelector("#status").textContent.includes("bundled fixture")',arg=doc['title'])
                for width,height in VIEWPORTS:
                    page.set_viewport_size({'width':width,'height':height})
                    check_geometry(page,doc['tiles'])
                print(f'{name}: {len(doc["tiles"])} sequences × {len(VIEWPORTS)} viewports PASS')
            # Render a valid boundary case and escaped user text using the same port.
            tile = deepcopy(fixtures['sequence_tcp']['tiles'][0])
            attack = '<img src=x onerror="alert(1)"><script>alert(1)</script>'
            tile['caption'] = attack
            tile['title'] = attack
            tile['participants'][0]['label'] = '<img src=x onerror=alert(1)>'
            tile['participants'][1]['detail'] = '界' * 120
            tile['messages'][0]['label'] = attack
            tile['messages'][0]['detail'] = 'W' * 360
            tile['status']['detail'] = attack
            validate_tiles([tile])
            page.evaluate('(tile)=>document.querySelector("#tiles").innerHTML=NEONVisual.renderTile(tile,0)',tile)
            check_geometry(page,[tile])
            assert page.locator('#tiles img,#tiles script,#tiles [onerror]').count() == 0
            assert not page.evaluate('violations'), page.evaluate('violations')
            assert not errors, errors
            browser.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()
            worker.join()
    mode = 'fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP'
    print(f'Sequence browser fixtures: PASS ({mode}; text bounds, native text size, scroll and escaping)')


if __name__ == '__main__':
    main()
