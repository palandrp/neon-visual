"""Measure and apply tile layouts in the fixture gallery."""
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.preview import PreviewHandler

VIEWPORTS = ((1920, 1080), (2048, 1152), (2560, 1440), (3840, 2160),
             (800, 1280), (390, 844), (320, 480))
NAMES = ('devops', 'devops.ru', 'sre', 'sre.ru', 'diagram_fixture', 'chart_fixture',
         'sequence_tcp', 'sequence_tcp.ru', 'sequence_oauth', 'sequence_oauth.ru',
         'packet_fixture', 'packet_fixture.ru', 'range_fixture', 'range_fixture.ru',
         'chart_annotations', 'chart_annotations.ru')


class QuietHandler(PreviewHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path == '/favicon.ico':
            self.send_response(204)
            self.end_headers()
        else:
            super().do_GET()


def load_offline(page, fixtures):
    html = (ROOT/'playground.html').read_text(encoding='utf-8')
    html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', html)
    html = re.sub(r'<link rel="stylesheet" href="([^"<>]+)">',
                  lambda m: '<style>'+(ROOT/m[1]).read_text(encoding='utf-8')+'</style>', html)
    scripts = re.findall(r'<script defer src="([^"<>]+)"></script>', html)
    html = re.sub(r'<script defer src="[^"<>]+"></script>', '', html)
    page.set_content(html)
    page.evaluate('''docs=>{window.fetch=async path=>{
      const name=/^examples\\/([a-z_.]+)\\.json$/.exec(path)?.[1];
      return {ok:Object.hasOwn(docs,name),json:async()=>docs[name]};
    };}''', fixtures)
    for path in scripts:
        page.add_script_tag(content=(ROOT/path).read_text(encoding='utf-8'))


def settle(page):
    page.evaluate('''async()=>{await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));}''')


def check_tiles(page, doc):
    problems = page.evaluate('''doc=>{
      const grid=document.querySelector('#tiles'), errors=[];
      const actual=Array.from(grid.children);
      if(actual.length!==doc.tiles.length)errors.push('tile count');
      if(document.documentElement.scrollWidth>innerWidth)errors.push('page overflow');
      if(document.querySelector('.ex-layout-probe'))errors.push('measurement leak');
      actual.forEach((tile,i)=>{
        const source=document.createElement('template');
        source.innerHTML=NEONVisual.renderTile(doc.tiles[i],i);
        const original=source.content.firstElementChild, id=doc.tiles[i].id;
        if(!tile.classList.contains('ex-layout-active'))errors.push(id+': no candidate');
        if(original.textContent!==tile.textContent)errors.push(id+': text changed');
        if(Array.from(original.querySelectorAll('svg'),s=>s.outerHTML).join('')!==
           Array.from(tile.querySelectorAll('svg'),s=>s.outerHTML).join(''))errors.push(id+': SVG changed');
        if(tile.scrollWidth>tile.clientWidth+1)errors.push(id+': tile overflow');
        for(const text of tile.querySelectorAll('.ex-layout-graphic :is(.ex-diagram-svg,.ex-graph,.ex-chart-svg) text,.ex-sequence-svg text,.ex-packet-svg text,.ex-range-svg text,.ex-chart-annotated text')){
          const m=text.getScreenCTM();
          if(!m || parseFloat(getComputedStyle(text).fontSize)*Math.hypot(m.a,m.b)<11.9){
            errors.push(id+': vector text floor');break;
          }
        }
        for(const region of tile.querySelectorAll('.ex-diagram-scroll,.ex-graph-scroll,.ex-chart-scroll,.ex-table-scroll')){
          if(!region.clientWidth)continue;
          if(region.scrollWidth>region.clientWidth+1){
            const old=region.scrollLeft;region.scrollLeft=region.scrollWidth;
            if(region.tabIndex!==0 || region.scrollLeft+region.clientWidth<region.scrollWidth-2)
              errors.push(id+': unreachable content');
            region.scrollLeft=old;
          }
        }
      });
      return errors;
    }''', doc)
    assert not problems, problems


def check_candidates(page, tile):
    page.set_viewport_size({'width':1920,'height':1080})
    settle(page)
    result = page.evaluate('''tile=>{
      const host=document.createElement('div');
      host.innerHTML=NEONVisual.renderTile(tile,999);
      document.querySelector('main').append(host);
      const el=host.firstElementChild, original=el.innerHTML, text=el.textContent;
      try {
        const candidates=NEONTileLayout.measure(el,[360,720,1500]);
        if(el.innerHTML!==original)throw Error('measurement changed original');
        const again=NEONTileLayout.measure(el,[360,720,1500]);
        if(JSON.stringify(candidates)!==JSON.stringify(again))throw Error('nondeterministic measurement');
        const wide=candidates.filter(c=>c.width===1500&&c.valid);
        const bottom=NEONTileLayout.choose(wide.filter(c=>c.placement==='bottom'));
        const best=NEONTileLayout.choose(wide);
        if(!wide.some(c=>c.placement==='left')||!wide.some(c=>c.placement==='right'))throw Error('missing side variants');
        if(!best || !bottom || best.height>=bottom.height || best.placement==='bottom')throw Error('packet legend not improved');
        for(const c of candidates.filter(c=>c.valid)){
          el.style.width=c.width+'px';
          const region=el.querySelector('.ex-packet-scroll');
          region.focus({preventScroll:true});
          NEONTileLayout.apply(el,c);
          if(el.textContent!==text || Math.abs(el.offsetHeight-c.height)>2)throw Error('candidate measurement differs');
          if(document.activeElement!==region)throw Error('focus lost');
          NEONTileLayout.reset(el);
          if(el.innerHTML!==original || document.activeElement!==region)throw Error('reset differs');
        }
        return {count:candidates.length,bottom:bottom.height,selected:best.height};
      }finally{host.remove();}
    }''', tile)
    print('Packet candidates:', result)


def check_boundaries(page, fixtures):
    result = page.evaluate('''fixtures=>{
      const host=document.createElement('div');
      document.querySelector('main').append(host);
      try {
        const range=structuredClone(fixtures.range_fixture.tiles[0]);
        const literal='<img src=x onerror=alert(1)>';
        range.interval='inclusive';range.domain={start:-1e12,end:1e12};
        range.segments=Array.from({length:24},(_,i)=>({id:'s-'+i,start:i,end:i,
          tone:'blue',label:i%2?'界'.repeat(80):literal,detail:'W'.repeat(240)}));
        host.innerHTML=NEONVisual.renderTile(range,998);
        let el=host.firstElementChild, text=el.textContent;
        for(const width of [320,1500]){
          const c=NEONTileLayout.choose(NEONTileLayout.measure(el,[width]));
          if(!c)throw Error('no layout for long legend');
          el.style.width=width+'px';NEONTileLayout.apply(el,c);
          if(el.textContent!==text || el.querySelector('img,[onerror]') ||
             el.querySelectorAll('.ex-range-legend li').length!==24 || el.scrollWidth>el.clientWidth+1)
            throw Error('long legend changed or overflowed');
          NEONTileLayout.reset(el);
        }
        host.innerHTML=NEONVisual.renderTile(fixtures.chart_annotations.tiles[0],998);
        el=host.firstElementChild;el.style.width='1500px';
        const data=el.querySelector('.ex-chart-data');data.open=true;
        const html=data.outerHTML, c=NEONTileLayout.choose(NEONTileLayout.measure(el,[1500]));
        if(!c)throw Error('no layout for open data');
        NEONTileLayout.apply(el,c);
        if(el.querySelector('.ex-chart-data')!==data || data.outerHTML!==html ||
           Math.abs(el.offsetHeight-c.height)>2)throw Error('open data changed');
        NEONTileLayout.reset(el);
        if(!data.open)throw Error('reset closed data');
        return true;
      }finally{host.remove();}
    }''', fixtures)
    assert result
    print('Tile boundaries: PASS (long legend, escaping, open data table)')


def main():
    fixtures = {name:json.loads((ROOT/f'examples/{name}.json').read_text(encoding='utf-8')) for name in NAMES}
    offline = os.getenv('NEON_VISUAL_BROWSER_OFFLINE') == '1'
    server = None if offline else ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler,directory=ROOT))
    worker = threading.Thread(target=server.serve_forever,daemon=True) if server else None
    if worker:
        worker.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            page = browser.new_page(viewport={'width':1920,'height':1080})
            errors = []
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            page.add_init_script("window.violations=[]; document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));")
            if offline:
                load_offline(page,fixtures)
                page.evaluate('window.violations=[]')
            else:
                page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
                assert page.locator('meta[http-equiv="Content-Security-Policy"]').count()==1
                for kind in ('script[src*="tile-layout.js?v="]','link[href*="tile-layout.css?v="]'):
                    assert page.locator(kind).count()==1
            for name,doc in fixtures.items():
                page.set_viewport_size({'width':1920,'height':1080})
                page.uncheck('#adaptive-layout')
                page.select_option('#fixture',name)
                page.wait_for_function('''titles=>JSON.stringify(Array.from(document.querySelectorAll('#tiles .ex-tile>header>h2'),n=>n.textContent))===JSON.stringify(titles)''',arg=[t['title'] for t in doc['tiles']])
                original = page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')
                page.check('#adaptive-layout')
                for width,height in VIEWPORTS:
                    page.set_viewport_size({'width':width,'height':height})
                    settle(page)
                    check_tiles(page,doc)
                page.uncheck('#adaptive-layout')
                settle(page)
                assert page.locator('#tiles .ex-layout-active').count()==0
                assert page.locator('#tiles').evaluate('el=>Array.from(el.children,t=>t.innerHTML)')==original
                print(f'{name}: {len(doc["tiles"])} tiles × {len(VIEWPORTS)} viewports PASS')
            check_candidates(page,fixtures['packet_fixture']['tiles'][0])
            check_boundaries(page,fixtures)
            assert not errors and not page.evaluate('violations'), (errors,page.evaluate('violations'))
            browser.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()
            worker.join()
    mode='fixture transport stub; CSP NOT RUN' if offline else 'HTTP, CSP'
    print(f'Adaptive tile layout: PASS ({mode})')


if __name__=='__main__':
    main()
