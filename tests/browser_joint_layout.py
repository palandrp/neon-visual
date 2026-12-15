"""Exercise joint width selection and placement with live tile measurements."""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
import threading

from playwright.sync_api import sync_playwright
from browser_sheet_layout import ROOT, VIEWPORTS, settle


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
        for(const p of tiles.slice(0,i)){
          if(t.x<p.x+p.w-.5 && t.x+t.w>p.x+.5 && t.y<p.y+p.h-.5 && t.y+t.h>p.y+.5)
            errors.push('overlap: '+i);
        }
        if(innerWidth<=620 && i && t.y<tiles[i-1].y+tiles[i-1].h-.5)errors.push('mobile order: '+i);
      }
      return {errors,tiles,height:box.height};
    }''')
    assert not result['errors'], result
    return result


def geometry(page):
    page.set_content('<main><div class="ex-grid" id="tiles"></div></main>')
    for name in ('preview.css', 'tiles.css', 'tile-layout.css', 'sheet-layout.css'):
        page.add_style_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    for name in ('tile-layout.js', 'sheet-layout.js', 'semantic-layout.js', 'joint-layout.js'):
        page.add_script_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');
      for(const [i,[span,height,kind]] of [[6,280,'architecture'],[6,70,'metric'],[6,70,'metric'],[6,70,'metric']].entries()){
        const tile=document.createElement('section');
        tile.className=`ex-tile ex-span-${span} ex-type-${kind}`;
        tile.innerHTML=`<header><h2>Tile ${i+1}</h2></header><div>Content ${i+1}</div>`;
        tile.lastElementChild.style.height=height+'px';
        if(i===1)tile.insertAdjacentHTML('beforeend','<details><summary>Data</summary><div style="height:400px">Full dataset</div></details>');
        grid.append(tile);
      }
      window.original=Array.from(grid.children,t=>t.innerHTML);
      window.stopSheet=NEONSheetLayout.observe(grid,{planner:NEONSemanticLayout.compose});
    }''')
    settle(page)
    baseline=bounds(page)
    page.evaluate('''()=>{stopSheet();window.stopSheet=NEONSheetLayout.observe(document.querySelector('#tiles'),
      {jointPlanner:NEONJointLayout.compose});}''')
    settle(page)
    packed=bounds(page)
    assert packed['height'] < baseline['height'], (baseline,packed)
    assert any(abs(a['w']-b['w'])>2 for a,b in zip(baseline['tiles'],packed['tiles'])), (baseline,packed)
    assert page.locator('#tiles h2').all_text_contents()==['Tile 1','Tile 2','Tile 3','Tile 4']
    print(f'Joint width choice: {baseline["height"]:.0f} -> {packed["height"]:.0f} px')
    page.locator('summary').focus()
    page.locator('summary').click()
    settle(page)
    assert page.locator('details').evaluate('el=>el.open')
    assert bounds(page)['height'] > packed['height']
    assert page.locator('summary').evaluate('el=>el===document.activeElement')
    page.locator('summary').click()
    settle(page)
    assert abs(bounds(page)['height']-packed['height']) < 2
    for width,height in VIEWPORTS:
        page.set_viewport_size({'width':width,'height':height})
        settle(page)
        result=bounds(page)
        if width<=620:
            assert all(abs(t['x'])<1 for t in result['tiles'])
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
    assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active,.ex-layout-probe').count()==0
    assert page.evaluate('Array.from(document.querySelector("#tiles").children,t=>t.innerHTML).every((v,i)=>v===original[i])')
    print('Joint live geometry: PASS (7 viewports, container resize, details, focus, cleanup)')


    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');grid.replaceChildren();
      for(let i=0;i<24;i++){
        const tile=document.createElement('section');
        tile.className=`ex-tile ex-span-${[2,5,3,7,4,12,6,8][i%8]} ex-type-list`;
        const header=document.createElement('header');const title=document.createElement('h2');
        title.textContent='Tile '+(i+1);header.append(title);
        const list=document.createElement('div');list.className='ex-list';
        for(let j=0;j<2+i%7;j++){
          const item=document.createElement('div');item.className='ex-item';
          const body=document.createElement('div');
          body.textContent=('Content '+i+'-'+j+' with several words. ').repeat(1+(i+j)%4);
          item.append(body);list.append(item);
        }
        tile.append(header,list);grid.append(tile);
      }
      window.texts=Array.from(grid.children,t=>t.textContent);
      window.stopSheet=NEONSheetLayout.observe(grid,{jointPlanner:NEONJointLayout.compose});
    }''')
    for width,height in ((1920,1080),(2560,1440),(390,844)):
        page.set_viewport_size({'width':width,'height':height})
        settle(page)
        assert len(bounds(page)['tiles'])==24
        assert page.evaluate('Array.from(document.querySelector("#tiles").children,t=>t.textContent).every((v,i)=>v===texts[i])')
        assert page.locator('#tiles > .ex-layout-active').count()==24
    page.evaluate('stopSheet()')
    settle(page)
    assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active,.ex-layout-probe').count()==0
    print('Mixed content: PASS (24 tiles, 3 viewports, preserved text)')
    page.add_style_tag(content=(ROOT/'static/diagrams.css').read_text(encoding='utf-8'))
    check_native_width(page)


def check_native_width(page):
    page.set_viewport_size({'width':1920,'height':1080})
    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');grid.replaceChildren();
      const tile=document.createElement('section');
      tile.className='ex-tile ex-span-2 ex-type-sequence';
      tile.innerHTML='<header><h2>Native diagram</h2></header>'+
        '<div class="ex-diagram-scroll ex-sequence-scroll" tabindex="0" role="region" aria-label="Native diagram">'+
        '<svg class="ex-sequence-svg" width="1100" height="200" viewBox="0 0 1100 200">'+
        '<text x="20" y="30">Start</text><text x="1000" y="30">End</text></svg></div>';
      grid.append(tile);
      window.stopSheet=NEONSheetLayout.observe(grid,{jointPlanner:NEONJointLayout.compose});
    }''')
    settle(page)
    region=page.locator('.ex-sequence-scroll')
    assert region.evaluate('el=>el.scrollWidth===el.clientWidth'), 'avoidable diagram scroll'
    bounds(page)
    page.set_viewport_size({'width':390,'height':844})
    settle(page)
    assert region.evaluate('el=>el.scrollWidth>el.clientWidth'), 'native width must be preserved'
    assert region.evaluate('el=>{el.scrollLeft=el.scrollWidth;return el.scrollLeft+el.clientWidth>=el.scrollWidth-1}')
    bounds(page)
    page.set_viewport_size({'width':1920,'height':1080})
    settle(page)
    assert region.evaluate('el=>el.scrollWidth===el.clientWidth')
    page.evaluate('stopSheet()')
    print('Native diagram: PASS (wider span discovery, narrow-screen scroll, resize)')


def check_avoidable_scroll(page):
    problems=page.evaluate('''()=>{
      const grid=document.querySelector('#tiles'), errors=[];
      const regions='.ex-diagram-scroll,.ex-graph-scroll,.ex-chart-scroll,.ex-table-scroll';
      for(const tile of grid.children){
        const overflow=Array.from(tile.querySelectorAll(regions)).reduce((n,el)=>
          n+Math.max(0,el.scrollWidth-el.clientWidth),0);
        if(!overflow)continue;
        const widths=[Math.floor(tile.offsetWidth),Math.floor(grid.clientWidth)];
        const valid=NEONTileLayout.measure(tile,widths).filter(c=>c.valid);
        if(valid.some(c=>c.overflowX===0))errors.push(tile.querySelector('h2').textContent);
      }
      return errors;
    }''')
    assert not problems, ('avoidable internal scrolling',problems)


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
            assert page.locator('script[src*="joint-layout.js?v="]').count()==1
        for name,doc in fixtures.items():
            page.set_viewport_size({'width':1920,'height':1080})
            page.uncheck('#joint-layout')
            page.select_option('#fixture',name)
            page.wait_for_function('''titles=>JSON.stringify(Array.from(document.querySelectorAll('#tiles .ex-tile>header>h2'),n=>n.textContent))===JSON.stringify(titles)''',arg=[t['title'] for t in doc['tiles']])
            original=page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')
            page.check('#joint-layout')
            for width,height in VIEWPORTS:
                page.set_viewport_size({'width':width,'height':height})
                settle(page)
                bounds(page)
                check_tiles(page,doc)
                check_avoidable_scroll(page)
            page.uncheck('#joint-layout')
            settle(page)
            assert page.locator('.ex-sheet-active,.ex-sheet-tile,.ex-layout-active').count()==0
            assert page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')==original
            print(f'{name}: {len(doc["tiles"])} tiles × {len(VIEWPORTS)} viewports PASS')
        page.check('#semantic-layout')
        page.check('#joint-layout')
        settle(page)
        assert page.locator('#semantic-layout').is_disabled()
        assert page.locator('#adaptive-sheet').is_disabled()
        assert page.locator('#adaptive-layout').is_disabled()
        bounds(page)
        page.uncheck('#joint-layout')
        settle(page)
        assert page.locator('#semantic-layout').is_checked()
        assert not page.locator('#semantic-layout').is_disabled()
        bounds(page)
        page.uncheck('#semantic-layout')
        settle(page)
        assert page.locator('.ex-sheet-active,.ex-layout-active').count()==0
        assert not page.evaluate('window.violations')
    finally:
        if server:
            server.shutdown()
            server.server_close()
            worker.join()


def check_content_density(page):
    """Wide native graphics should not reserve large unused columns."""
    from layout_quality_report import SNAPSHOT, metrics

    page.goto('about:blank')
    page.set_viewport_size({'width':3840,'height':2160})
    page.set_content('''<style>
      *{box-sizing:border-box}body{margin:0;font:14px system-ui}main{padding:16px}
      .ex-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px}
      .ex-tile{padding:10px;border:1px solid;min-width:0}
      .ex-span-12{grid-column:span 12}.ex-span-3{grid-column:span 3}
      .ex-tile h2,.ex-caption{margin:0}.ex-caption{font-size:14px}
      .ex-diagram-scroll{max-width:100%;overflow-x:auto}
      .ex-sequence-svg{display:block;width:auto;height:auto;max-width:none;margin:auto}
      @media(max-width:620px){.ex-grid{grid-template-columns:1fr}.ex-tile{grid-column:1}}
      </style><main><div id="tiles" class="ex-grid"></div></main>''')
    for name in ('tile-layout.css','sheet-layout.css'):
        page.add_style_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    for name in ('tile-layout.js','sheet-layout.js','semantic-layout.js','joint-layout.js'):
        page.add_script_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');
      for(let i=0;i<24;i++){
        const t=document.createElement('section'), native=i%5===0;
        t.className=`ex-tile ex-span-${native?12:3} ex-type-${native?'sequence':'metric'}`;
        t.innerHTML=`<header><h2>Tile ${i+1}</h2></header>`+(native?
          '<div class="ex-diagram-scroll"><svg class="ex-sequence-svg" width="1000" height="220" viewBox="0 0 1000 220"><text x="20" y="20">Start</text><text x="900" y="20">End</text></svg></div><p class="ex-caption">A short explanation.</p>':
          '<div style="height:84px">Supporting content</div>');
        grid.append(t);
      }
    }''')
    reference=page.evaluate(SNAPSHOT)
    page.evaluate('''()=>{window.stopSheet=NEONSheetLayout.observe(document.querySelector('#tiles'),{jointPlanner:NEONJointLayout.compose})}''')
    settle(page)
    result=bounds(page)
    measured=page.evaluate(SNAPSHOT)
    row=metrics(measured,reference['tiles'],(8,8))
    assert row['scroll_px']==0
    native=[t for t in measured['tiles'] if t['kind']=='sequence']
    assert all(t['w']<2300 for t in native),native
    assert all(t['content_slack_px2']<200000 for t in native),native
    assert result['height']<reference['height'],(reference['height'],result['height'])
    # SVG viewport width alone overstates occupancy when viewBox aspect differs.
    letterbox=page.evaluate('''()=>{
      const t=document.createElement('section');t.className='ex-tile';
      t.style.width='600px';t.innerHTML='<div class="ex-diagram-scroll"><svg width="100%" height="100" viewBox="0 0 100 100"><rect width="100" height="100"/></svg></div>';
      document.querySelector('main').append(t);
      const slack=NEONTileLayout.contentSlack(t);t.remove();return slack;
    }''')
    assert letterbox>40000,letterbox
    page.set_viewport_size({'width':390,'height':844})
    settle(page)
    bounds(page)
    assert page.locator('#tiles .ex-diagram-scroll').evaluate_all('els=>els.every(e=>e.scrollWidth>e.clientWidth)')
    page.evaluate('stopSheet()')
    settle(page)
    assert page.locator('.ex-layout-probe,.ex-sheet-active,.ex-layout-active').count()==0
    print(f'Content density: PASS (24 tiles, native width, SVG letterboxing, mobile scroll; {reference["height"]:.0f} -> {result["height"]:.0f} px)')


def check_table_density(page):
    """Short columns should not consume a full desktop row without benefit."""
    page.goto('about:blank')
    page.set_viewport_size({'width':3840,'height':2160})
    page.set_content('<main><div id="tiles" class="ex-grid"></div></main>')
    for name in ('preview.css','tiles.css','tile-layout.css','sheet-layout.css'):
        page.add_style_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    for name in ('tile-layout.js','sheet-layout.js','semantic-layout.js','joint-layout.js'):
        page.add_script_tag(content=(ROOT/'static'/name).read_text(encoding='utf-8'))
    result=page.evaluate('''()=>{
      const grid=document.querySelector('#tiles');
      const table=document.createElement('section');
      table.className='ex-tile ex-type-table ex-span-12';
      table.innerHTML='<header><h2>Service inventory</h2></header>'+
        '<div class="ex-table-scroll"><table class="ex-table">'+
        '<thead><tr><th>Service</th><th>Owner</th><th>State</th></tr></thead><tbody>'+
        Array.from({length:7},(_,i)=>`<tr><th>Service ${i+1}</th><td>Platform team</td><td>Ready</td></tr>`).join('')+
        '</tbody></table></div>';
      for(let i=0;i<12;i++) {
        if(i===3)grid.append(table);
        const tile=document.createElement('section');
        tile.className='ex-tile ex-type-metric ex-span-3';
        tile.innerHTML='<header><h2>Supporting metric</h2></header><div style="height:100px">Measured value</div>';
        grid.append(tile);
      }
      const [compact,wide]=NEONTileLayout.measure(table,[1000,3000],{contentAware:true});
      window.original=Array.from(grid.children,t=>t.textContent);
      window.stopSheet=NEONSheetLayout.observe(grid,{jointPlanner:NEONJointLayout.compose});
      return {compact,wide};
    }''')
    compact,wide=result['compact'],result['wide']
    assert compact['overflowX']==wide['overflowX']==0
    assert compact['height']==wide['height'],result
    assert wide['contentSlack']>compact['contentSlack']*2,result
    settle(page)
    bounds(page)
    table=page.locator('.ex-type-table')
    width=table.evaluate('t=>t.getBoundingClientRect().width')
    assert width<2000,width
    assert table.locator('.ex-table-scroll').evaluate('t=>t.scrollWidth===t.clientWidth')
    assert page.evaluate("()=>Array.from(document.querySelector('#tiles').children,t=>t.textContent)")==page.evaluate('original')
    page.set_viewport_size({'width':390,'height':844})
    settle(page)
    bounds(page)
    assert page.evaluate("()=>Array.from(document.querySelector('#tiles').children,t=>t.textContent)")==page.evaluate('original')
    page.evaluate('stopSheet()')
    settle(page)
    assert page.locator('.ex-layout-probe,.ex-sheet-active,.ex-layout-active').count()==0
    print(f'Table density: PASS (short columns, content, mobile order; desktop width {width:.0f} px)')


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
            check_content_density(page)
            check_table_density(page)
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
    print('Joint composition: PASS ('+('geometry only' if args.geometry_only else 'fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP')+')')


if __name__=='__main__':
    main()
