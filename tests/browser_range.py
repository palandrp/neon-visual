"""Segmented range geometry, legend, text bounds, escaping and CSP."""
from copy import deepcopy
from functools import partial
from http.server import ThreadingHTTPServer
import json
import math
import os
import threading

from playwright.sync_api import sync_playwright
from browser_sequence import ROOT, VIEWPORTS, QuietHandler, load_offline
from neon_visual.schema import validate_tiles

NAMES = ('range_fixture', 'range_fixture.ru')


def check_geometry(page, tiles):
    assert page.locator('.ex-range-svg').count() == len(tiles)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'page overflow'
    problems = page.evaluate('''() => {
      const errors=[];
      for(const svg of document.querySelectorAll('.ex-range-svg')){
        const region=svg.closest('.ex-range-scroll'), box=svg.viewBox.baseVal;
        if(svg.getBoundingClientRect().width+1<box.width) errors.push('compressed SVG');
        if(region.tabIndex!==0 || region.scrollHeight>region.clientHeight+2) errors.push('inaccessible region');
        if(region.scrollWidth>region.clientWidth+1){
          region.scrollLeft=region.scrollWidth;
          if(region.scrollLeft+region.clientWidth<region.scrollWidth-2) errors.push('unreachable right edge');
          region.scrollLeft=0;
        }
        for(const group of svg.querySelectorAll('.ex-range-segment')){
          const rect=group.querySelector('rect').getBBox();
          if(rect.x<0||rect.y<0||rect.x+rect.width>box.width+.01||rect.y+rect.height>box.height) errors.push('segment outside viewBox');
          for(const text of group.querySelectorAll('text')){
            const b=text.getBBox();
            if(parseFloat(getComputedStyle(text).fontSize)<12||!b.width||b.x<rect.x-.5||b.y<rect.y-.5||b.x+b.width>rect.x+rect.width+.5||b.y+b.height>rect.y+rect.height+.5) errors.push('segment text outside rectangle: '+text.textContent);
          }
        }
        for(const item of svg.closest('.ex-tile').querySelectorAll('.ex-range-legend li,.ex-range-gaps,.ex-range-summary')){
          if(!item.getClientRects().length||item.scrollWidth>item.clientWidth+1||item.scrollHeight>item.clientHeight+1) errors.push('legend overflow');
        }
      }
      return errors;
    }''')
    assert not problems, problems
    for i, tile in enumerate(tiles):
        section = page.locator('.ex-type-segmented-range').nth(i)
        assert section.locator('.ex-range-legend li').count() == len(tile['segments'])
        desc = section.locator('desc').text_content()
        extra = int(tile['interval'] == 'inclusive')
        start, stop = tile['domain']['start'], tile['domain']['end']+extra
        width = min(1200, max(360, len(tile['segments'])*112))
        left = 32 if tile.get('continuation') in ('before','both') else 8
        expected = []
        for j, s in enumerate(tile['segments']):
            entry = section.locator('.ex-range-legend li').nth(j)
            assert entry.is_visible() and s['label'] in entry.text_content() and s['label'] in desc
            if 'detail' in s:
                assert s['detail'] in entry.text_content() and s['detail'] in desc
            expected.append((left+(s['start']-start)*width/(stop-start), (s['end']+extra-s['start'])*width/(stop-start)))
        actual = section.locator('.ex-range-segment rect').evaluate_all('(nodes)=>nodes.map(n=>[+n.getAttribute("x"),+n.getAttribute("width")])')
        assert len(actual) == len(expected)
        assert all(math.isclose(a,b,rel_tol=1e-12,abs_tol=1e-12) for row,ref in zip(actual,expected) for a,b in zip(row,ref)), (actual,expected)
        before = tile.get('continuation') in ('before','both')
        after = tile.get('continuation') in ('after','both')
        assert section.locator('.ex-range-continuation').count() == int(before)+int(after)


def main():
    offline = os.getenv('NEON_VISUAL_BROWSER_OFFLINE') == '1'
    fixtures = {name: json.loads((ROOT/f'examples/{name}.json').read_text(encoding='utf-8')) for name in NAMES}
    for doc in fixtures.values():
        validate_tiles(doc['tiles'])
    server = None if offline else ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=ROOT))
    worker = threading.Thread(target=server.serve_forever, daemon=True) if server else None
    if worker:
        worker.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'), args=['--no-sandbox'])
            page = browser.new_page(viewport={'width':1920,'height':1080})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda msg: errors.append(msg.text) if msg.type=='error' else None)
            page.add_init_script("window.violations=[]; document.addEventListener('securitypolicyviolation', e=>violations.push(e.violatedDirective));")
            if offline:
                initial = json.loads((ROOT/'examples/sequence_tcp.json').read_text(encoding='utf-8'))
                load_offline(page, {'sequence_tcp':initial, **fixtures})
                page.evaluate('window.violations=[]')
            else:
                page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
                assert page.locator('meta[http-equiv="Content-Security-Policy"]').count() == 1
            for name,doc in fixtures.items():
                page.select_option('#fixture',name)
                page.wait_for_function('(title)=>document.querySelector("#title").textContent===title && document.querySelector("#status").textContent.includes("bundled fixture")',arg=doc['title'])
                for width,height in VIEWPORTS:
                    page.set_viewport_size({'width':width,'height':height})
                    check_geometry(page,doc['tiles'])
                print(f'{name}: {len(doc["tiles"])} ranges × {len(VIEWPORTS)} viewports PASS')
            # Extreme ratio, 24 segments, long text and escaping.
            tile = deepcopy(fixtures['range_fixture']['tiles'][0])
            attack = '<img src=x onerror="alert(1)"><script>alert(1)</script>'
            tile.update(title=attack,caption=attack,unit='<script>',span=2,domain={'start':-10**12,'end':10**12})
            tile['segments'] = [dict(tile['segments'][0],id=f's-{i}',start=i,end=i,
                                     label='界'*80 if i%2 else attack,detail='W'*240 if i%2 else attack)
                                for i in range(24)]
            validate_tiles([tile])
            page.evaluate('(tile)=>document.querySelector("#tiles").innerHTML=NEONVisual.renderTile(tile,0)',tile)
            for width,height in VIEWPORTS:
                page.set_viewport_size({'width':width,'height':height})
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
    print('Range browser fixtures: PASS ('+('fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP')+'; geometry, legend, text and escaping)')


if __name__ == '__main__':
    main()
