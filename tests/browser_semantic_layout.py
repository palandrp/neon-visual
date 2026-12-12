"""Check semantic composition in the browser and fixture gallery."""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
import threading

from playwright.sync_api import sync_playwright
from browser_sheet_layout import ROOT, VIEWPORTS, bounds, settle


def geometry(page):
    page.set_content('<main><div class="ex-grid" id="tiles"></div></main>')
    for name in ('preview.css', 'tiles.css', 'tile-layout.css', 'sheet-layout.css'):
        page.add_style_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    for name in ('tile-layout.js', 'sheet-layout.js', 'semantic-layout.js'):
        page.add_script_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');
      for(const [i,[span,height,kind]] of [[2,80,'list'],[4,140,'architecture'],[2,80,'list']].entries()){
        const tile=document.createElement('section');
        tile.className=`ex-tile ex-span-${span} ex-type-${kind}`;
        tile.innerHTML=`<header><h2>Tile ${i+1}</h2></header><div>Content ${i+1}</div>`;
        tile.lastElementChild.style.height=height+'px';
        grid.append(tile);
      }
      window.stop=NEONSheetLayout.observe(grid);
    }''')
    settle(page)
    base=bounds(page)
    page.evaluate('''()=>{stop();window.stop=NEONSheetLayout.observe(document.querySelector('#tiles'),
      {planner:NEONSemanticLayout.compose});}''')
    settle(page)
    plan=bounds(page)
    assert abs(plan['height']-base['height'])<1, (base,plan)
    assert plan['tiles'][1]['x']>base['tiles'][1]['x']+10
    assert plan['tiles'][2]['x']>base['tiles'][2]['x']+10
    print('Focal element and conclusion: PASS (same sheet height)')
    for width,height in VIEWPORTS:
        page.set_viewport_size({'width':width,'height':height})
        settle(page)
        actual=bounds(page)
        assert len(actual['tiles'])==3
        if width<=620:
            assert all(abs(t['x'])<1 for t in actual['tiles'])
    page.set_viewport_size({'width':1920,'height':1080})
    settle(page)
    page.locator('main').evaluate('el=>el.style.width="760px"')
    settle(page)
    bounds(page)
    page.evaluate('stop()')
    settle(page)
    assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active,.ex-layout-probe').count()==0
    assert page.locator('#tiles h2').all_text_contents()==['Tile 1','Tile 2','Tile 3']
    print('Semantic geometry: PASS (7 viewports, container resize and cleanup)')


def gallery(page, offline):
    from browser_tile_layout import NAMES, QuietHandler, load_offline, check_tiles
    fixtures={name:json.loads((ROOT/f'examples/{name}.json').read_text(encoding='utf-8')) for name in NAMES}
    server=None if offline else ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=ROOT))
    worker=threading.Thread(target=server.serve_forever,daemon=True) if server else None
    if worker:
        worker.start()
    try:
        if offline:
            load_offline(page,fixtures)
        else:
            page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
            assert page.locator('script[src*="semantic-layout.js?v="]').count()==1
        for name,doc in fixtures.items():
            page.set_viewport_size({'width':1920,'height':1080})
            page.uncheck('#semantic-layout')
            page.select_option('#fixture',name)
            page.wait_for_function('''titles=>JSON.stringify(Array.from(document.querySelectorAll('#tiles .ex-tile>header>h2'),n=>n.textContent))===JSON.stringify(titles)''',arg=[t['title'] for t in doc['tiles']])
            original=page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')
            page.check('#semantic-layout')
            for width,height in VIEWPORTS:
                page.set_viewport_size({'width':width,'height':height})
                settle(page)
                bounds(page)
                check_tiles(page,doc)
            page.uncheck('#semantic-layout')
            settle(page)
            assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active').count()==0
            assert page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')==original
            print(f'{name}: {len(doc["tiles"])} tiles × {len(VIEWPORTS)} viewports PASS')
        page.check('#adaptive-sheet')
        page.check('#semantic-layout')
        settle(page)
        assert page.locator('#adaptive-sheet').is_disabled()
        assert page.locator('#adaptive-layout').is_disabled()
        bounds(page)
        page.uncheck('#semantic-layout')
        settle(page)
        assert page.locator('#adaptive-sheet').is_checked()
        assert not page.locator('#adaptive-sheet').is_disabled()
        bounds(page)
        page.uncheck('#adaptive-sheet')
        settle(page)
        assert page.locator('.ex-sheet-active,.ex-layout-active').count()==0
        assert not page.evaluate('window.violations')
    finally:
        if server:
            server.shutdown()
            server.server_close()
            worker.join()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--geometry-only',action='store_true')
    args=parser.parse_args()
    offline=os.getenv('NEON_VISUAL_BROWSER_OFFLINE')=='1'
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        try:
            errors=[]
            page=browser.new_page(viewport={'width':1920,'height':1080})
            page.on('pageerror',lambda e:errors.append(str(e)))
            geometry(page)
            if not args.geometry_only:
                page.close()
                page=browser.new_page(viewport={'width':1920,'height':1080})
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
                page.add_init_script("window.violations=[];document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));")
                gallery(page,offline)
            assert not errors, errors
        finally:
            browser.close()
    print('Semantic composition: PASS ('+('geometry only' if args.geometry_only else 'fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP')+')')


if __name__=='__main__':
    main()
