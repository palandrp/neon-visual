"""VIS-002: geometry, visible legend, native text size and CSP."""
from copy import deepcopy
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
import threading

from playwright.sync_api import sync_playwright
from browser_sequence import ROOT, VIEWPORTS, QuietHandler, load_offline
from neon_visual.schema import validate_tiles

NAMES = ('packet_fixture', 'packet_fixture.ru')


def check_geometry(page, tiles):
    assert page.locator('.ex-packet-svg').count() == len(tiles)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'page overflow'
    problems = page.evaluate('''() => {
      const errors=[];
      for(const svg of document.querySelectorAll('.ex-packet-svg')){
        const region=svg.closest('.ex-packet-scroll');
        const box=svg.viewBox.baseVal;
        if(svg.getBoundingClientRect().width+1<box.width) errors.push('compressed SVG');
        if(region.tabIndex!==0 || region.scrollHeight>region.clientHeight+2) errors.push('inaccessible region');
        if(region.scrollWidth>region.clientWidth+1){
          region.scrollLeft=region.scrollWidth;
          if(region.scrollLeft+region.clientWidth<region.scrollWidth-2) errors.push('unreachable right edge');
          region.scrollLeft=0;
        }
        for(const group of svg.querySelectorAll('.ex-packet-field,.ex-packet-tail')){
          const rect=group.querySelector('rect').getBBox();
          if(rect.x<0||rect.y<0||rect.x+rect.width>box.width||rect.y+rect.height>box.height) errors.push('field outside viewBox');
          for(const text of group.querySelectorAll('text')){
            const b=text.getBBox();
            if(parseFloat(getComputedStyle(text).fontSize)<12||!b.width||b.x<rect.x-0.5||b.y<rect.y-0.5||b.x+b.width>rect.x+rect.width+0.5||b.y+b.height>rect.y+rect.height+0.5) errors.push('field text outside rectangle: '+text.textContent);
          }
        }
        const ticks=[...svg.querySelectorAll('.ex-packet-tick')].map(t=>t.getBBox());
        if(ticks.some((t,i)=>t.x<0||t.x+t.width>box.width||(i>0&&ticks[i-1].x+ticks[i-1].width>t.x))) errors.push('ruler overlap or overflow');
        for(const item of svg.closest('.ex-tile').querySelectorAll('.ex-packet-legend li')){
          if(!item.getClientRects().length||item.scrollWidth>item.clientWidth+1||item.scrollHeight>item.clientHeight+1) errors.push('legend overflow');
        }
      }
      return errors;
    }''')
    assert not problems, problems
    for i, tile in enumerate(tiles):
        section = page.locator('.ex-type-packet-header').nth(i)
        fields = [f for row in tile['rows'] for f in row]
        if 'tail' in tile:
            fields.append(tile['tail'])
        assert section.locator('.ex-packet-field').count() == sum(map(len, tile['rows']))
        assert section.locator('.ex-packet-tail').count() == int('tail' in tile)
        assert section.locator('.ex-packet-legend li').count() == len(fields)
        desc = section.locator('desc').text_content()
        for index, field in enumerate(fields):
            entry = section.locator('.ex-packet-legend li').nth(index)
            assert entry.is_visible() and field['label'] in entry.text_content()
            assert field['label'] in desc
            if 'detail' in field:
                assert field['detail'] in entry.text_content() and field['detail'] in desc
        actual = section.locator('.ex-packet-field rect').evaluate_all('(nodes)=>nodes.map(n=>[+n.getAttribute("x"),+n.getAttribute("width")])')
        pitch = max(18, (320 + tile['row_bits'] - 1) // tile['row_bits'])
        expected = []
        for row in tile['rows']:
            offset = 0
            for field in row:
                expected.append([8 + offset * pitch, field['bits'] * pitch])
                offset += field['bits']
        assert actual == expected, (actual, expected)


def main():
    offline = os.getenv('NEON_VISUAL_BROWSER_OFFLINE') == '1'
    fixtures = {name: json.loads((ROOT / f'examples/{name}.json').read_text(encoding='utf-8')) for name in NAMES}
    for doc in fixtures.values():
        validate_tiles(doc['tiles'])
    server = None if offline else ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=ROOT))
    worker = threading.Thread(target=server.serve_forever, daemon=True) if server else None
    if worker:
        worker.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
            page = browser.new_page(viewport={'width':1920,'height':1080})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
            page.add_init_script("window.violations=[]; document.addEventListener('securitypolicyviolation', e=>violations.push(e.violatedDirective));")
            if offline:
                # Shared offline loader selects the initial sequence fixture.
                initial = json.loads((ROOT/'examples/sequence_tcp.json').read_text(encoding='utf-8'))
                load_offline(page, {'sequence_tcp': initial, **fixtures})
                page.evaluate('window.violations=[]')
            else:
                page.goto(f'http://127.0.0.1:{server.server_port}/playground.html', wait_until='networkidle')
                assert page.locator('meta[http-equiv="Content-Security-Policy"]').count() == 1
            for name, doc in fixtures.items():
                page.select_option('#fixture', name)
                page.wait_for_function('(title)=>document.querySelector("#title").textContent===title && document.querySelector("#status").textContent.includes("bundled fixture")', arg=doc['title'])
                for width, height in VIEWPORTS:
                    page.set_viewport_size({'width': width, 'height': height})
                    check_geometry(page, doc['tiles'])
                print(f'{name}: {len(doc["tiles"])} headers × {len(VIEWPORTS)} viewports PASS')
            # One-bit fields, two-digit keys, maximal lengths, 64-bit row, and untrusted text.
            tile = deepcopy(fixtures['packet_fixture']['tiles'][0])
            attack = '<img src=x onerror="alert(1)"><script>alert(1)</script>'
            tile.update(title=attack, caption=attack, span=3, row_bits=64)
            tile['rows'] = [[{'id':f'f-{r}-{i}', 'bits':1 if i<15 else 49,
                              'label':'界'*80 if i%2 else attack, 'tone':'blue',
                              'detail':'W'*240 if i%2 else attack}
                             for i in range(16)] for r in range(6)]
            tile['tail'].update(label=attack, detail=attack, max_bytes=4096, step_bytes=4096)
            validate_tiles([tile])
            page.evaluate('(tile)=>document.querySelector("#tiles").innerHTML=NEONVisual.renderTile(tile,0)', tile)
            for width, height in VIEWPORTS:
                page.set_viewport_size({'width': width, 'height': height})
                check_geometry(page, [tile])
            assert page.locator('#tiles img,#tiles script,#tiles [onerror]').count() == 0
            assert not page.evaluate('violations'), page.evaluate('violations')
            assert not errors, errors
            browser.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()
            worker.join()
    print('Packet browser fixtures: PASS ('+('fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP')+'; geometry, native text size, legend and escaping)')


if __name__ == '__main__':
    main()
