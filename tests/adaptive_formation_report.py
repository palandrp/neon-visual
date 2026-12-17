"""Compare fixed and adaptive formations using measured tile geometries."""
import argparse
from functools import partial
from hashlib import sha256
from http.server import ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import threading

from formation_report import requests, holes
from layout_quality_report import ROOT

NODE = r'''
const fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({});
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),context);
const engine=vm.runInContext('NEONFormationLayout',context);
const work=JSON.parse(fs.readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(work.map(r=>{
  const options={gap:r.gap,focalIndex:r.focalIndex??undefined,targetAspect:r.targetAspect};
  let start=performance.now();
  const fixed=engine.form(r.items,options),fixedMs=performance.now()-start;
  start=performance.now();
  const adaptive=engine.adapt(r.items,fixed,{...options,allowTradeoff:r.allowTradeoff});
  const adaptiveMs=performance.now()-start;
  const fixedPlan={...fixed,placements:fixed.placements.map(p=>({...p,variant:0}))};
  return {fixed_plan:fixedPlan,adaptive_plan:adaptive,fixed_ms:fixedMs,adaptive_ms:adaptiveMs,
    fixed:engine.evaluateAdaptive(r.items,fixedPlan,options),
    adaptive:engine.evaluateAdaptive(r.items,adaptive,options)};
})));'''

# Probe a fixed viewport. The layout token belongs to the width at which it
# was measured; it can be reused by the renderer in that measurement context.
PROBE = '''widths=>Array.from(document.querySelector('#tiles').children,(tile,i)=>{
  const candidates=NEONTileLayout.measure(tile,widths[i]);
  return widths[i].flatMap(width=>{
    const best=NEONTileLayout.choose(candidates.filter(c=>c.width===width && c.valid && c.overflowX===0));
    return best?[{w:best.width,h:best.height,layout:best}]:[];
  });
})'''


def snapshot_variants(rows, request):
    """Return observed desktop rectangles, without renderer layout tokens."""
    series = sorted((r for r in rows if r['fixture'] == request['fixture']
                     and r['viewport'][0] >= 1920 and r['viewport'][0] != request['reference_viewport'][0]
                     and not r['scroll_px']), key=lambda r:r['viewport'])
    result = []
    for i, item in enumerate(request['items']):
        seen = {(item['w'], item['h'])}
        variants = []
        for row in series:
            tile = row['tiles'][i]
            key = tile['w'],tile['h']
            if not tile['overflow'] and key not in seen:
                variants.append(dict(w=key[0], h=key[1], source_viewport=row['viewport']))
                seen.add(key)
        result.append(variants[:10])
    return result


def probe_widths(items):
    return [sorted({max(1, round(t['w']*factor)) for factor in (.65,.8,.9,1,1.15,1.3,1.5)})
            for t in items]


def measured_variants(work):
    from playwright.sync_api import sync_playwright
    from layout_quality_report import Handler, SETTLE, SNAPSHOT, composition_corpus, load_document

    documents = composition_corpus()
    server = ThreadingHTTPServer(('127.0.0.1',0), partial(Handler,directory=ROOT))
    worker = threading.Thread(target=server.serve_forever,daemon=True)
    worker.start()
    result = {}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),
                                        args=['--no-sandbox'])
            try:
                page = browser.new_page(viewport={'width':1920,'height':1080})
                errors = []
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
                page.add_init_script("window.violations=[];document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));")
                page.goto(f'http://127.0.0.1:{server.server_port}/playground.html',wait_until='networkidle')
                page.wait_for_function("document.querySelector('#status').textContent.includes('bundled fixture')")
                for r in work:
                    name = r['fixture']
                    raw = documents.get(name)
                    if raw is None or sha256(raw).hexdigest() != r['sha256']:
                        raise ValueError(f'{name}: fixture differs from the geometry report')
                    width,height = r['reference_viewport']
                    page.uncheck('#joint-layout')
                    page.set_viewport_size({'width':width,'height':height})
                    page.check('#adaptive-layout')
                    load_document(page,json.loads(raw))
                    page.evaluate(SETTLE)
                    page.check('#joint-layout')
                    page.evaluate(SETTLE)
                    snapshot = page.evaluate(SNAPSHOT)['tiles']
                    if len(snapshot) != len(r['items']) or any(
                        t['title'] != title or t['kind'] != item['kind'] or t['overflow'] or
                        abs(t['w']-item['w']) > 1 or abs(t['h']-item['h']) > 1
                        for t,item,title in zip(snapshot,r['items'],r['titles'])):
                        raise ValueError(f'{name}: reference geometry changed; regenerate the layout quality report')
                    candidates = page.evaluate(PROBE,probe_widths(r['items']))
                    if len(candidates) != len(r['items']) or page.locator('.ex-layout-probe').count():
                        raise RuntimeError(f'{name}: incomplete variant measurement')
                    result[name] = [[dict(v,source_viewport=r['reference_viewport']) for v in variants
                                     if abs(v['w']-item['w'])>1 or abs(v['h']-item['h'])>1]
                                    for item,variants in zip(r['items'],candidates,strict=True)]
                    print(f'{name}: {sum(map(len,result[name]))} measured variants',file=sys.stderr,flush=True)
                if errors or page.evaluate('window.violations'):
                    raise RuntimeError(f'Browser errors: {errors}; CSP: {page.evaluate("window.violations")}')
                return browser.version,result
            finally:
                browser.close()
    finally:
        server.shutdown();server.server_close();worker.join()


def prepare(rows, reference_width=1920, gap=8, target_aspect=1.6, focal=None,
            browser=False, allow_tradeoff=False):
    if not math.isfinite(target_aspect) or not .5 <= target_aspect <= 3:
        raise ValueError('Invalid target aspect')
    work = list(requests(rows,reference_width,gap,1,1,focal or {}))
    chromium,catalog = measured_variants(work) if browser else (None,{})
    for r in work:
        variants = catalog[r['fixture']] if browser else snapshot_variants(rows,r)
        for item,options in zip(r['items'],variants,strict=True):
            item['variants'] = options
        r.update(targetAspect=target_aspect,allowTradeoff=allow_tradeoff)
    return chromium,work


def compare(work):
    raw = subprocess.run(['node','-e',NODE,str(ROOT/'static/formation-layout.js')],
                         input=json.dumps(work,allow_nan=False),text=True,capture_output=True,check=True)
    results = []
    for r,result in zip(work,json.loads(raw.stdout),strict=True):
        for name in ('fixed','adaptive'):
            metrics = result[name]
            independent = holes(result[f'{name}_plan'],r['gap'])
            if any(abs(metrics[k]-value)>1e-7 for k,value in independent.items()):
                raise ValueError(f"{r['fixture']}: cavity measurement mismatch")
        result.update(fixture=r['fixture'],sha256=r['sha256'],reference_viewport=r['reference_viewport'],
                      focal_index=result['fixed_plan']['focalIndex'],items=r['items'],titles=r['titles'])
        results.append(result)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report',type=Path,help='JSON from layout_quality_report.py')
    parser.add_argument('--series',choices=('baseline','working_tree'),default='working_tree')
    parser.add_argument('--reference-width',type=int,default=1920)
    parser.add_argument('--gap',type=float,default=8)
    parser.add_argument('--target-aspect',type=float,default=1.6)
    parser.add_argument('--browser',action='store_true',help='Measure candidate widths in the reference viewport')
    parser.add_argument('--allow-tradeoff',action='store_true',help='Allow bounded aspect, focal and route drift')
    parser.add_argument('--focal',action='append',default=[],metavar='FIXTURE=INDEX')
    args = parser.parse_args()
    focal = {}
    for hint in args.focal:
        name,sep,index = hint.partition('=')
        if not sep or not name or name in focal:
            parser.error('Use a unique FIXTURE=INDEX focal hint')
        try:
            focal[name] = int(index)
        except ValueError:
            parser.error('Focal index must be an integer')
    report = json.loads(args.report.read_text(encoding='utf-8'))
    chromium,work = prepare(report[args.series],args.reference_width,args.gap,args.target_aspect,
                            focal,args.browser,args.allow_tradeoff)
    print(json.dumps(dict(source_revision=report.get(f'{args.series}_revision'),series=args.series,
                          planner_sha256=sha256((ROOT/'static/formation-layout.js').read_bytes()).hexdigest(),
                          source_chromium=report.get('chromium'),measurement_chromium=chromium,
                          variant_source='browser' if args.browser else 'desktop_snapshots',
                          gap=args.gap,target_aspect=args.target_aspect,allow_tradeoff=args.allow_tradeoff,
                          score_version=2,results=compare(work)),indent=2,ensure_ascii=False,allow_nan=False))


if __name__ == '__main__':
    main()
