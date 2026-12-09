"""Line annotation rendering, geometry, escaping and CSP in the gallery."""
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

NAMES = ('chart_annotations', 'chart_annotations.ru')


def check_geometry(page, tiles):
    assert page.locator('.ex-chart-annotated').count() == len(tiles)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'page overflow'
    problems = page.evaluate('''() => {
      const errors=[];
      for(const svg of document.querySelectorAll('.ex-chart-annotated')){
        const region=svg.closest('.ex-chart-scroll'),box=svg.viewBox.baseVal;
        if(svg.getBoundingClientRect().width+1<box.width) errors.push('compressed SVG');
        if(region.tabIndex!==0 || region.scrollHeight>region.clientHeight+2) errors.push('inaccessible region');
        if(region.scrollWidth>region.clientWidth+1){
          region.scrollLeft=region.scrollWidth;
          if(region.scrollLeft+region.clientWidth<region.scrollWidth-2) errors.push('unreachable right edge');
          region.scrollLeft=0;
        }
        for(const text of svg.querySelectorAll('text')){
          const b=text.getBBox();
          if(parseFloat(getComputedStyle(text).fontSize)<12 || !b.width || b.x < -1 || b.y < -1 || b.x+b.width>box.width+1 || b.y+b.height>box.height+1) errors.push('text outside viewBox: '+text.textContent);
        }
        const phaseRects=[...svg.querySelectorAll('.ex-chart-phase rect')].map(n=>n.getBBox());
        for(const text of svg.querySelectorAll('.ex-chart-phase-label')){
          const b=text.getBBox();
          if(!phaseRects.some(r=>b.x>=r.x-1&&b.x+b.width<=r.x+r.width+1&&b.y>=r.y-1&&b.y+b.height<=r.y+r.height+1)) errors.push('phase label outside region: '+text.textContent);
        }
        for(const group of svg.querySelectorAll('.ex-chart-event:has(.ex-chart-event-badge)')){
          const r=group.querySelector('rect').getBBox(),b=group.querySelector('text').getBBox();
          if(b.x<r.x-1||b.x+b.width>r.x+r.width+1||b.y<r.y-1||b.y+b.height>r.y+r.height+1) errors.push('event label outside badge');
        }
        for(const item of svg.closest('.ex-tile').querySelectorAll('.ex-chart-annotations li')){
          if(!item.getClientRects().length||item.scrollWidth>item.clientWidth+1||item.scrollHeight>item.clientHeight+1) errors.push('annotation legend overflow');
        }
      }
      return errors;
    }''')
    assert not problems, problems
    for i, tile in enumerate(tiles):
        section = page.locator('.ex-type-chart').nth(i)
        svg = section.locator('.ex-chart-annotated')
        model = page.evaluate('(tile)=>NEONCharts.layout(tile)', tile)
        regions, events = tile.get('regions', []), tile.get('events', [])
        assert svg.locator('.ex-chart-phase rect').count() == len(regions)
        assert svg.locator('.ex-chart-event-badge').count() == len(events)
        assert svg.locator('.ex-chart-event-point').count() == sum('series_index' in e for e in events)
        assert section.locator('.ex-chart-annotations li').count() == len(regions)+len(events)
        assert svg.locator('.ex-chart-line').count() == len(tile['series'])
        assert section.locator('.ex-chart-data tbody tr').count() == len(tile['labels'])
        desc = svg.locator('desc').text_content()
        for j, annotation in enumerate(regions+events):
            entry = section.locator('.ex-chart-annotations li').nth(j)
            assert entry.is_visible() and annotation['label'] in entry.text_content() and annotation['label'] in desc
            if 'detail' in annotation:
                assert annotation['detail'] in entry.text_content() and annotation['detail'] in desc
        p = model['plot']
        x = lambda index: p['x']+p['w']*index/(len(tile['labels'])-1)
        for j, region in enumerate(regions):
            rect = svg.locator('.ex-chart-phase rect').nth(j)
            assert math.isclose(float(rect.get_attribute('x')), x(region['start_index']), abs_tol=1e-8)
            assert math.isclose(float(rect.get_attribute('width')), x(region['end_index'])-x(region['start_index']), abs_tol=1e-8)
        points = [e for e in events if 'series_index' in e]
        for j, event in enumerate(points):
            point = svg.locator('.ex-chart-event-point').nth(j)
            sample = model['marks'][event['series_index']]['marks'][event['index']]
            assert math.isclose(float(point.get_attribute('cx')), x(event['index']), abs_tol=1e-8)
            assert math.isclose(float(point.get_attribute('cy')), sample['y'], abs_tol=1e-8)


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
                page.goto(f'http://127.0.0.1:{server.server_port}/playground.html', wait_until='networkidle')
                assert page.locator('meta[http-equiv="Content-Security-Policy"]').count() == 1
            for name, doc in fixtures.items():
                page.select_option('#fixture', name)
                page.wait_for_function('(title)=>document.querySelector("#title").textContent===title && document.querySelector("#status").textContent.includes("bundled fixture")', arg=doc['title'])
                for width,height in VIEWPORTS:
                    page.set_viewport_size({'width':width,'height':height})
                    check_geometry(page, doc['tiles'])
                print(f'{name}: {len(doc["tiles"])} charts × {len(VIEWPORTS)} viewports PASS')
            # Dense adjacent regions, simultaneous events, long labels and escaped text.
            tile = deepcopy(fixtures[NAMES[0]]['tiles'][0])
            attack = '<img src=x onerror="alert(1)"><script>alert(1)</script>'
            tile.update(span=2, title=attack, caption=attack, x_axis='界'*64, y_axis='W'*64)
            tile['labels'] = [f'{i}-'+('W'*62 if i<10 else '界'*61) for i in range(24)]
            tile['series'][0]['values'] = list(range(24))
            tile['regions'] = [dict(id=f'p-{i}', label='界'*64, tone='amber', start_index=i, end_index=i+1, detail=attack) for i in range(6)]
            tile['events'] = [dict(id=f'e-{i}', label=attack, tone='red', index=0, series_index=0, detail='W'*240) for i in range(6)]
            validate_tiles([tile])
            page.evaluate('(tile)=>document.querySelector("#tiles").innerHTML=NEONVisual.renderTile(tile,0)', tile)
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
    print('Chart annotation browser fixtures: PASS ('+('fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP')+'; geometry, native text size, legends and escaping)')


if __name__ == '__main__':
    main()
