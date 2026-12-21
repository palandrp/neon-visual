"""Exercise sheet packing, responsive placement and live tile heights."""
import argparse
import json
import os
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = ((1920, 1080), (2048, 1152), (2560, 1440), (3840, 2160),
             (800, 1280), (390, 844), (320, 480))


def settle(page):
    page.evaluate('''async()=>{await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));}''')


def bounds(page):
    result = page.evaluate('''()=>{
      const grid=document.querySelector('#tiles'), box=grid.getBoundingClientRect();
      const tiles=Array.from(grid.children,t=>{
        const b=t.getBoundingClientRect();
        return {x:b.x-box.x,y:b.y-box.y,w:b.width,h:b.height};
      });
      const errors=[];
      if(!grid.classList.contains('ex-sheet-active'))errors.push('sheet inactive');
      if(document.documentElement.scrollWidth>innerWidth)errors.push('page overflow');
      if(grid.querySelector('.ex-layout-probe'))errors.push('probe leak');
      for(const [i,t] of tiles.entries()){
        if(t.x<-.5 || t.y<-.5 || t.x+t.w>box.width+.5 || t.y+t.h>box.height+.5)
          errors.push('outside sheet: '+i);
        if(i){const p=tiles[i-1];if(t.y<p.y-.5 || (Math.abs(t.y-p.y)<.5 && t.x<p.x-.5))errors.push('reading order: '+i);}
        for(const p of tiles.slice(0,i)){
          if(t.x<p.x+p.w-.5 && t.x+t.w>p.x+.5 && t.y<p.y+p.h-.5 && t.y+t.h>p.y+.5)
            errors.push('overlap: '+i);
        }
      }
      return {errors,tiles,height:box.height};
    }''')
    assert not result['errors'], result
    return result


def check_live_geometry(page):
    page.set_content('<main><div class="ex-grid" id="tiles"></div></main>')
    for name in ('preview.css', 'tiles.css', 'tile-layout.css', 'sheet-layout.css'):
        page.add_style_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    for name in ('tile-layout.js', 'sheet-layout.js'):
        page.add_script_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');
      for(const [i,h] of [300,80,80,80].entries()){
        const tile=document.createElement('section');
        tile.className='ex-tile ex-span-6 ex-type-metric';
        tile.innerHTML=`<header><h2>Tile ${i+1}</h2></header><div style="height:${h}px">Content ${i+1}</div>`;
        if(i===1)tile.insertAdjacentHTML('beforeend','<details><summary>Data</summary><div style="height:400px">Full dataset</div></details>');
        grid.append(tile);
      }
      window.stopTiles=NEONTileLayout.observe(grid);
    }''')
    settle(page)
    legacy = page.locator('#tiles').evaluate('el=>el.getBoundingClientRect().height')
    page.evaluate('''()=>{stopTiles();window.stopSheet=NEONSheetLayout.observe(document.querySelector('#tiles'));}''')
    settle(page)
    packed = bounds(page)
    assert packed['height'] < legacy, (legacy, packed)
    assert abs(packed['tiles'][1]['x']-packed['tiles'][2]['x']) < 1, packed
    assert packed['tiles'][2]['y'] < packed['tiles'][0]['h'], packed
    print(f'Unequal heights: {legacy:.0f} -> {packed["height"]:.0f} px')
    page.locator('summary').focus()
    page.locator('summary').click()
    settle(page)
    assert page.locator('details').evaluate('el=>el.open')
    assert bounds(page)['height'] > packed['height']
    assert page.locator('summary').evaluate('el=>el===document.activeElement')
    page.locator('summary').click()
    settle(page)
    assert abs(bounds(page)['height']-packed['height']) < 1
    for width,height in VIEWPORTS:
        page.set_viewport_size({'width':width,'height':height})
        settle(page)
        result = bounds(page)
        if width <= 620:
            assert all(abs(t['x']) < 1 for t in result['tiles'])
    # A host can resize the sheet without resizing the viewport.
    page.set_viewport_size({'width':1920,'height':1080})
    settle(page)
    page.locator('main').evaluate('el=>el.style.width="760px"')
    settle(page)
    bounds(page)
    page.locator('main').evaluate('el=>el.style.width=""')
    settle(page)
    bounds(page)
    page.evaluate('stopSheet()')
    settle(page)
    assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active').count()==0
    assert page.locator('#tiles > .ex-tile').count()==4
    print('Live geometry: PASS (7 viewports, container resize, details, focus, cleanup)')

    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');grid.replaceChildren();
      for(let i=0;i<24;i++){
        const span=[2,5,3,7,4,12,6,8][i%8];
        const tile=document.createElement('section');
        tile.className=`ex-tile ex-span-${span} ex-type-metric`;
        tile.innerHTML=`<header><h2>Tile ${i+1}</h2></header><div style="height:${40+(i*73)%380}px">Content ${i+1}</div>`;
        grid.append(tile);
      }
      window.stopSheet=NEONSheetLayout.observe(grid);
    }''')
    for width,height in VIEWPORTS:
        page.set_viewport_size({'width':width,'height':height})
        settle(page)
        assert len(bounds(page)['tiles'])==24
    # Mobile browser chrome changes height, not the widths of the sheet tracks.
    page.set_viewport_size({'width':392,'height':785})
    settle(page)
    page.evaluate('window.scrollTo(0,500)')
    settle(page)
    original = bounds(page)
    scroll_y = page.evaluate('window.scrollY')
    assert scroll_y > 0
    page.evaluate('''()=>{
      window.gridMutations=0;
      window.gridMutationWatch=new MutationObserver(records=>gridMutations+=records.length);
      gridMutationWatch.observe(document.querySelector('#tiles'),
        {attributes:true,attributeFilter:['class','style']});
    }''')
    for height in (841,785,841,785):
        page.set_viewport_size({'width':392,'height':height})
        settle(page)
        assert page.evaluate('gridMutations')==0
        assert bounds(page)==original
        assert abs(page.evaluate('window.scrollY')-scroll_y)<=1
    page.set_viewport_size({'width':420,'height':785})
    settle(page)
    assert page.evaluate('gridMutations')>0
    bounds(page)
    page.evaluate('gridMutationWatch.disconnect()')
    print('Mobile height-only resize: PASS (stable grid and scroll position, width change still reflows)')
    page.evaluate('stopSheet()')
    settle(page)
    assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active').count()==0
    print('Mixed spans: PASS (24 tiles × 7 viewports)')


def gallery(page, offline):
    from browser_tile_layout import NAMES, QuietHandler, load_offline, check_tiles
    fixtures = {name:json.loads((ROOT/f'examples/{name}.json').read_text(encoding='utf-8')) for name in NAMES}
    server = None if offline else ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=ROOT))
    worker = threading.Thread(target=server.serve_forever,daemon=True) if server else None
    if worker:
        worker.start()
    try:
        if offline:
            load_offline(page,fixtures)
        else:
            page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
            assert page.locator('script[src*="sheet-layout.js?v="]').count()==1
            assert page.locator('link[href*="sheet-layout.css?v="]').count()==1
        for name,doc in fixtures.items():
            page.set_viewport_size({'width':1920,'height':1080})
            page.uncheck('#adaptive-sheet')
            page.uncheck('#adaptive-layout')
            page.select_option('#fixture',name)
            page.wait_for_function('''titles=>JSON.stringify(Array.from(document.querySelectorAll('#tiles .ex-tile>header>h2'),n=>n.textContent))===JSON.stringify(titles)''',arg=[t['title'] for t in doc['tiles']])
            original=page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')
            page.check('#adaptive-sheet')
            for width,height in VIEWPORTS:
                page.set_viewport_size({'width':width,'height':height})
                settle(page)
                bounds(page)
                check_tiles(page,doc)
            page.uncheck('#adaptive-sheet')
            settle(page)
            assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active').count()==0
            assert page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')==original
            print(f'{name}: {len(doc["tiles"])} tiles × {len(VIEWPORTS)} viewports PASS')
        page.check('#adaptive-layout')
        settle(page)
        assert page.locator('#tiles .ex-layout-active').count() > 0
        page.check('#adaptive-sheet')
        settle(page)
        bounds(page)
        assert page.locator('#adaptive-layout').is_disabled()
        page.uncheck('#adaptive-sheet')
        settle(page)
        assert page.locator('#adaptive-layout').is_checked()
        assert page.locator('#tiles .ex-sheet-tile').count()==0
        assert page.locator('#tiles .ex-layout-active').count() > 0
        page.uncheck('#adaptive-layout')
        settle(page)
        assert page.locator('#tiles .ex-layout-active').count()==0
        assert not page.evaluate('window.violations'), page.evaluate('window.violations')
    finally:
        if server:
            server.shutdown()
            server.server_close()
            worker.join()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--geometry-only',action='store_true',help='Run the DOM geometry tests without gallery resources.')
    args=parser.parse_args()
    offline=os.getenv('NEON_VISUAL_BROWSER_OFFLINE')=='1'
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        try:
            page=browser.new_page(viewport={'width':1920,'height':1080})
            errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            check_live_geometry(page)
            if not args.geometry_only:
                page.close()
                page=browser.new_page(viewport={'width':1920,'height':1080})
                page.on('pageerror',lambda error:errors.append(str(error)))
                page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
                page.add_init_script("window.violations=[]; document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));")
                gallery(page,offline)
            assert not errors, errors
        finally:
            browser.close()
    mode='geometry only' if args.geometry_only else 'fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP'
    print(f'Adaptive sheet layout: PASS ({mode})')


if __name__=='__main__':
    main()
