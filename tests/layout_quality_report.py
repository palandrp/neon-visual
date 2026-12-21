"""Compare measured gallery compositions against a Git revision."""
import argparse
from collections import deque
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import threading

ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = ((1920, 1080), (2048, 1152), (2560, 1440), (3840, 2160),
             (800, 1280), (390, 844), (320, 480))
VISUAL = {'graph', 'cycle', 'loop', 'hierarchy', 'architecture', 'sequence',
          'packet-header', 'segmented-range', 'chart', 'flow', 'levels'}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.path == '/favicon.ico':
            self.send_response(204)
            self.end_headers()
        else:
            super().do_GET()


# Use the same measurement implementation on both revisions, even when the
# baseline does not expose contentSlack. The module is evaluated in a local
# scope; the page's renderer and planner remain untouched.
SNAPSHOT = "()=>{\n" + (ROOT/'static/tile-layout.js').read_text(encoding='utf-8') + '''

  const grid=document.querySelector('#tiles'), b=grid.getBoundingClientRect();
  return {width:b.width,height:b.height,columns:getComputedStyle(grid).gridTemplateColumns.split(/\\s+/).length,tiles:Array.from(grid.children,t=>{
    const r=t.getBoundingClientRect();
    return {x:r.x-b.x,y:r.y-b.y,w:r.width,h:r.height,
      kind:Array.from(t.classList).find(c=>c.startsWith('ex-type-'))?.slice(8),
      title:t.querySelector('header h2')?.textContent,content_slack_px2:NEONTileLayout.contentSlack(t),svg:Array.from(t.querySelectorAll('svg'),e=>e.outerHTML),
      overflow:Array.from(t.querySelectorAll('.ex-diagram-scroll,.ex-graph-scroll,.ex-chart-scroll,.ex-table-scroll'))
        .reduce((n,e)=>n+Math.max(0,e.scrollWidth-e.clientWidth),0),text:t.textContent};
  })};
}'''
SETTLE = '''async()=>{await document.fonts.ready;
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}'''


def cavities(tiles, width, height, gap_x, gap_y):
    """Measure enclosed empty regions after absorbing normal gutters."""
    # Assigned widths are rounded down by the sheet engine. Absorb its
    # subpixel gaps, but not missing columns or content-sized gaps.
    dx, dy = gap_x / 2 + .6, gap_y / 2 + .6
    boxes = [(max(0, t['x']-dx), max(0, t['y']-dy),
              min(width, t['x']+t['w']+dx), min(height, t['y']+t['h']+dy))
             for t in tiles]
    xs = sorted({0, width, *(v for b in boxes for v in (b[0], b[2]))})
    ys = sorted({0, height, *(v for b in boxes for v in (b[1], b[3]))})
    nx, ny = len(xs)-1, len(ys)-1
    occupied = set()
    for x1, y1, x2, y2 in boxes:
        occupied.update((i, j) for i in range(xs.index(x1), xs.index(x2))
                        for j in range(ys.index(y1), ys.index(y2)))
    seen = set(occupied)

    def flood(start):
        if start in seen:
            return 0
        queue = deque([start])
        seen.add(start)
        area = 0
        while queue:
            i, j = queue.popleft()
            area += (xs[i+1]-xs[i]) * (ys[j+1]-ys[j])
            for a, b in ((i-1,j), (i+1,j), (i,j-1), (i,j+1)):
                if 0 <= a < nx and 0 <= b < ny and (a,b) not in seen:
                    seen.add((a,b))
                    queue.append((a,b))
        return area

    for i in range(nx):
        flood((i,0)); flood((i,ny-1))
    for j in range(ny):
        flood((0,j)); flood((nx-1,j))
    holes = [flood((i,j)) for i in range(nx) for j in range(ny)
             if (i,j) not in seen]
    return sum(holes), max(holes, default=0)


def metrics(snapshot, reference, gaps):
    tiles = snapshot['tiles']
    width, height = snapshot['width'], snapshot['height']
    assert width > 0 and height > 0 and len(tiles) == len(reference)
    for i, tile in enumerate(tiles):
        x,y,w,h = (tile[k] for k in ('x','y','w','h'))
        assert tile['text'] == reference[i]['text'], ('changed content', i)
        assert tile.get('svg') == reference[i].get('svg'), ('changed SVG', i)
        assert x >= -.5 and y >= -.5 and x+w <= width+.5 and y+h <= height+.5, ('bounds', i)
        for q in tiles[:i]:
            assert not (x < q['x']+q['w']-.5 and x+w > q['x']+.5 and
                        y < q['y']+q['h']-.5 and y+h > q['y']+.5), ('overlap', i)
    total, largest = cavities(tiles,width,height,*gaps)
    area = width*height
    visual = [i for i,t in enumerate(reference) if t['kind'] in VISUAL]
    focal = max(visual,key=lambda i:reference[i]['w']*reference[i]['h']) if visual else None
    def distance(t):
        return abs((t['x']+t['w']/2)/width-.5)+abs((t['y']+t['h']/2)/height-.5)

    columns = snapshot['columns']
    pitch = (width+gaps[0])/columns
    envelopes = []
    for c in range(columns):
        x = (c+.5)*pitch-gaps[0]/2
        covered = [t for t in tiles if t['x']-.6 <= x <= t['x']+t['w']+.6]
        envelopes.append((min((t['y'] for t in covered), default=height),
                          max((t['y']+t['h'] for t in covered), default=0)))
    contour = sum(abs(a[0]-b[0])+abs(a[1]-b[1]) for a,b in zip(envelopes,envelopes[1:]))
    contour /= 2*max(1,columns-1)*height
    weights = [t['w']*t['h'] for t in reference]
    max_weight = max(weights, default=1)
    radial = sum(w/max_weight*distance(t)+(1-w/max_weight)*max(0,.35-distance(t))*.35
                 for w,t in zip(weights,tiles))/max(1,len(tiles))
    first,last = tiles[0],tiles[-1]
    anchors = (first['x']+width-last['x']-last['w'])/width + (first['y']+height-last['y']-last['h'])/height
    ordered = sorted(range(len(tiles)),key=lambda i:(round(tiles[i]['y'],1),tiles[i]['x']))
    rank = {index:i for i,index in enumerate(ordered)}
    inversions = sum(rank[i]>rank[j] for i in range(len(tiles)) for j in range(i+1,len(tiles)))
    occupied = sum(t['w']*t['h'] for t in tiles)
    slack = sum(min(t['w']*t['h'], max(0,t.get('content_slack_px2',0))) for t in tiles)
    return {'height_px':round(height,2), 'empty_ratio':round(max(0,1-occupied/area),6),
            'content_slack_ratio':round(slack/area,6),
            'effective_empty_ratio':round(max(0,1-(occupied-slack)/area),6),
            'void_ratio':round(total/area,6), 'largest_void_ratio':round(largest/area,6),
            'contour':round(contour,6), 'radial':round(radial,6), 'anchors':round(anchors,6),
            'focal_index':focal, 'focal_distance':round(distance(tiles[focal]),6) if focal is not None else None,
            'reading_inversions':inversions, 'scroll_px':sum(t['overflow'] for t in tiles),
            'tiles':[{**{k:t[k] for k in ('title','kind','x','y','w','h','overflow')},
                      'content_slack_px2':t.get('content_slack_px2',0)} for t in tiles]}


def composition_corpus(root=ROOT):
    paths = sorted((root/'tests/fixtures/composition').glob('*.json'))
    if not paths:
        raise ValueError('Composition corpus is empty')
    return {path.stem:path.read_bytes() for path in paths}


def external_documents(paths):
    result = {}
    for path in paths:
        raw = path.read_bytes()
        doc = json.loads(raw)
        if not isinstance(doc,dict) or not isinstance(doc.get('tiles'),list) or not 1 <= len(doc['tiles']) <= 24:
            raise ValueError(f'Expected a document with 1–24 tiles: {path}')
        if path.stem in result:
            raise ValueError(f'Duplicate document name: {path.stem}')
        result[path.stem] = raw
    return result


def load_document(page, doc):
    # Use the same renderer and layout controls as the gallery. The document
    # bytes are supplied by the caller, independently of the checked-out revision.
    page.evaluate('''doc=>{
      stopLayout?.(); stopLayout=null;
      document.querySelector('#title').textContent=doc.title;
      document.querySelector('#subtitle').textContent=doc.subtitle;
      document.querySelector('#tiles').innerHTML=doc.tiles.map((tile,i)=>NEONVisual.renderTile(tile,i)).join('');
      updateLayout();
    }''',doc)


def measure(browser, root, names=None, viewports=VIEWPORTS, documents=None):
    server = ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=root))
    worker = threading.Thread(target=server.serve_forever,daemon=True)
    worker.start()
    page = browser.new_page(viewport={'width':1920,'height':1080})
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.add_init_script("window.violations=[];document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));")
    result = []
    try:
        page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
        options = page.locator('#fixture option').evaluate_all('nodes=>nodes.map(n=>n.value)')
        if names:
            assert set(names)<=set(options), 'unknown fixture'
        # Finish the initial asynchronous gallery fetch before replacing tiles.
        page.wait_for_function("document.querySelector('#status').textContent.includes('bundled fixture')")
        selected = documents if documents is not None else names or options
        for name in selected:
            raw = documents[name] if documents is not None else (root/'examples'/f'{name}.json').read_bytes()
            doc = json.loads(raw)
            page.uncheck('#joint-layout')
            page.check('#adaptive-layout')
            if documents is not None:
                load_document(page,doc)
            else:
                page.select_option('#fixture',name)
            page.wait_for_function('''titles=>JSON.stringify(Array.from(document.querySelectorAll('#tiles .ex-tile>header>h2'),n=>n.textContent))===JSON.stringify(titles)''',arg=[t['title'] for t in doc['tiles']])
            for width,height in viewports:
                page.uncheck('#joint-layout')
                page.set_viewport_size({'width':width,'height':height})
                page.evaluate(SETTLE)
                reference = page.evaluate(SNAPSHOT)['tiles']
                gaps = page.locator('#tiles').evaluate('el=>{const s=getComputedStyle(el);return [parseFloat(s.columnGap)||0,parseFloat(s.rowGap)||0]}')
                timing = page.evaluate('''async()=>{
                  const start=performance.now(), box=document.querySelector('#joint-layout');
                  box.checked=true;box.dispatchEvent(new Event('change'));
                  const sync=performance.now()-start;
                  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                  return {sync_ms:Math.round(sync),settle_ms:Math.round(performance.now()-start)};
                }''')
                assert page.locator('#tiles').evaluate('el=>el.classList.contains("ex-sheet-active")')
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                assert not page.locator('.ex-layout-probe').count()
                snapshot = page.evaluate(SNAPSHOT)
                row = metrics(snapshot,reference,gaps)
                available_height = page.locator('#tiles').evaluate('el=>Math.max(1,innerHeight-Math.max(0,el.getBoundingClientRect().top+scrollY))')
                result.append({'fixture':name,'sha256':sha256(raw).hexdigest(),'viewport':[width,height],
                               'sheet_width_px':snapshot['width'],'available_height_px':available_height,**row,**timing})
            print(f'{root.name}: {name} × {len(viewports)}',file=sys.stderr,flush=True)
        assert not errors and not page.evaluate('window.violations'), (errors,page.evaluate('window.violations'))
        return result
    finally:
        page.close()
        server.shutdown(); server.server_close(); worker.join()


def compare(before, after):
    index = lambda rows: {(r['fixture'],tuple(r['viewport']),r['sha256']):r for r in rows}
    a,b = index(before),index(after)
    assert a.keys()==b.keys(), 'fixture corpus changed'
    fields = ('height_px','empty_ratio','content_slack_ratio','effective_empty_ratio','void_ratio','largest_void_ratio','focal_distance',
              'contour','radial','anchors','reading_inversions','scroll_px','sync_ms','settle_ms')
    delta = []
    for key in a:
        old, new = a[key], b[key]
        assert old['focal_index'] == new['focal_index'], ('changed focal reference', key)
        assert [(t['title'],t['kind']) for t in old['tiles']] == [(t['title'],t['kind']) for t in new['tiles']], ('changed tiles', key)
        scroll_changes = [{'index':i,'title':t['title'],'before_px':p['overflow'],'after_px':t['overflow']}
                          for i,(p,t) in enumerate(zip(old['tiles'],new['tiles'])) if p['overflow'] != t['overflow']]
        delta.append({'fixture':key[0],'viewport':key[1],
                      **{f:round(new[f]-old[f],6) for f in fields if old.get(f) is not None and new.get(f) is not None},
                      'scroll_changes':scroll_changes})
    return delta


def summarize(delta):
    fields = ('height_px','empty_ratio','content_slack_ratio','effective_empty_ratio','void_ratio','largest_void_ratio','focal_distance',
              'contour','radial','anchors','reading_inversions','scroll_px','sync_ms','settle_ms')
    result = {}
    for field in fields:
        values = [row[field] for row in delta if field in row]
        if values:
            result[field] = {'decreased':sum(v<0 for v in values), 'increased':sum(v>0 for v in values),
                             'unchanged':sum(v==0 for v in values), 'mean_delta':round(sum(values)/len(values),6)}
    return result



def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline-ref',help='Git revision to compare with the working tree')
    corpus=parser.add_mutually_exclusive_group()
    corpus.add_argument('--fixtures',nargs='+',help='Limit measurement to named gallery fixtures')
    corpus.add_argument('--composition-corpus',action='store_true',help='Measure the bundled full explanations instead of gallery fixtures')
    corpus.add_argument('--document',type=Path,nargs='+',help='Measure external JSON documents without adding them to the repository')
    parser.add_argument('--desktop-only',action='store_true',help='Measure the four landscape desktop viewports')
    args=parser.parse_args()
    from playwright.sync_api import sync_playwright

    viewports=VIEWPORTS[:4] if args.desktop_only else VIEWPORTS
    documents=composition_corpus() if args.composition_corpus else external_documents(args.document) if args.document else None
    with TemporaryDirectory() as directory, sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        try:
            report={'chromium':browser.version,
                    'corpus':'external' if args.document else 'composition' if args.composition_corpus else 'gallery',
                    'working_tree_revision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()}
            if args.baseline_ref:
                revision=subprocess.check_output(['git','rev-parse','--verify',args.baseline_ref+'^{commit}'],cwd=ROOT,text=True).strip()
                archive=Path(directory)/'baseline.tar'
                with archive.open('wb') as out:
                    subprocess.run(['git','archive',revision],cwd=ROOT,stdout=out,check=True)
                baseline=Path(directory)/'baseline';baseline.mkdir()
                with tarfile.open(archive) as tar:
                    tar.extractall(baseline,filter='data')
                report['baseline_revision']=revision
                report['baseline']=measure(browser,baseline,args.fixtures,viewports,documents)
            report['working_tree']=measure(browser,ROOT,args.fixtures,viewports,documents)
            if 'baseline' in report:
                report['delta']=compare(report['baseline'],report['working_tree'])
                report['summary']=summarize(report['delta'])
            print(json.dumps(report,indent=2,allow_nan=False))
        finally:
            browser.close()


if __name__=='__main__':
    main()
