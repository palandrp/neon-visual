"""Compare viewport-independent formations with measured sheet geometry."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess

from layout_quality_report import ROOT, cavities

NODE = r'''
const fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({});
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),context);
const engine=vm.runInContext('NEONFormationLayout',context);
const requests=JSON.parse(fs.readFileSync(0,'utf8'));
const results=requests.map(r=>{
  const start=performance.now();
  const plan=engine.form(r.items,{gap:r.gap,focalIndex:r.focalIndex??undefined,
    targetAspect:r.targetAspect,groupCompaction:r.groupCompaction,multiState:r.multiState});
  const ms=performance.now()-start;
  return {plan,ms,formation:engine.evaluate(r.items,plan,{gap:r.gap,targetAspect:r.targetAspect}),
    baseline:engine.evaluate(r.items,{...r.baseline,focalIndex:plan.focalIndex},{targetAspect:r.targetAspect}),
    fits:r.targets.map(t=>engine.fit(plan,{width:t.width,height:t.height,
      minScale:r.minScale,maxScale:r.maxScale}))};
});
process.stdout.write(JSON.stringify(results));
'''


def available(row):
    # Older reports lack the sheet width and visible content area. Their
    # occupied width and raw viewport height are only approximate constraints.
    width = row.get('sheet_width_px')
    height = row.get('available_height_px')
    return {'width': width if width is not None else max(t['x']+t['w'] for t in row['tiles']),
            'height': height if height is not None else row['viewport'][1],
            'source': 'measured' if width is not None and height is not None else 'estimated'}


def requests(rows, reference_width, gap, min_scale, max_scale, focal):
    grouped = {}
    for row in rows:
        grouped.setdefault(row['fixture'], []).append(row)
    if not grouped or set(focal)-set(grouped):
        raise ValueError('Missing fixture or unknown focal fixture')
    for name, series in sorted(grouped.items()):
        references = [row for row in series if row['viewport'][0] == reference_width]
        if len(references) != 1:
            raise ValueError(f'{name}: expected one reference viewport')
        ref = references[0]
        identity = [(t['title'], t['kind']) for t in ref['tiles']]
        if any(row['sha256'] != ref['sha256'] or
               [(t['title'], t['kind']) for t in row['tiles']] != identity for row in series):
            raise ValueError(f'{name}: inconsistent document')
        if ref['scroll_px']:
            raise ValueError(f'{name}: use a scroll-free reference viewport')
        placements = [dict(index=i, **{k:t[k] for k in ('x','y','w','h')})
                      for i,t in enumerate(ref['tiles'])]
        targets = [dict(viewport=row['viewport'], **available(row)) for row in series]
        width = max(available(ref)['width'],max(t['x']+t['w'] for t in placements))
        height = max(ref['height_px'],max(t['y']+t['h'] for t in placements))
        yield {'fixture':name,'sha256':ref['sha256'],'reference_viewport':ref['viewport'],
               'items':[dict(w=t['w'],h=t['h'],kind=t['kind']) for t in ref['tiles']],
               'titles':[t['title'] for t in ref['tiles']],
               'focalIndex':focal.get(name,ref['focal_index']), 'gap':gap,
               'minScale':min_scale,'maxScale':max_scale,
               'baseline':dict(width=width,height=height,placements=placements),
               'targets':targets}


def holes(plan, gap):
    area, largest = cavities(plan['placements'],plan['width'],plan['height'],gap,gap)
    size = plan['width']*plan['height']
    return {'voidRatio':area/size,'largestVoid':largest/size}


def compare(rows, reference_width=1920, gap=8, min_scale=1, max_scale=1,
            focal=None, target_aspect=1.6, group_compaction=True, multi_state=True):
    if not math.isfinite(target_aspect) or not .5 <= target_aspect <= 3:
        raise ValueError("Invalid target aspect")
    work = list(requests(rows,reference_width,gap,min_scale,max_scale,focal or {}))
    for request in work:
        request["targetAspect"] = target_aspect
        request["groupCompaction"] = group_compaction
        request["multiState"] = multi_state
    raw = subprocess.run(['node','-e',NODE,str(ROOT/'static/formation-layout.js')],
                         input=json.dumps(work),text=True,capture_output=True,check=True)
    results = []
    for r,result in zip(work,json.loads(raw.stdout),strict=True):
        plan = result['plan']
        result['formation'].update(holes(plan,gap))
        result['baseline'].update(holes(r['baseline'],gap))
        fits = [dict(**target,**{'formation_width':f['width'],'formation_height':f['height'],
                    'scale':f['scale'],'fits_width':f['fitsWidth'],'fits_height':f['fitsHeight']})
                for target,f in zip(r['targets'],result['fits'],strict=True)]
        results.append({'fixture':r['fixture'],'sha256':r['sha256'],
                        'reference_viewport':r['reference_viewport'],
                        'focal_index':plan['focalIndex'],'focal_title':r['titles'][plan['focalIndex']],
                        'baseline_plan':r['baseline'],'formation_plan':plan,
                        'baseline':result['baseline'],'formation':result['formation'],
                        'formation_ms':round(result['ms'],3),'fits':fits})
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report',type=Path,help='JSON from layout_quality_report.py')
    parser.add_argument('--series',choices=('baseline','working_tree'),default='working_tree')
    parser.add_argument('--reference-width',type=int,default=1920)
    parser.add_argument('--gap',type=float,default=8)
    parser.add_argument('--target-aspect',type=float,default=1.6,help='Preferred formation width/height ratio (0.5–3)')
    parser.add_argument('--no-group-compaction', action='store_true',
                        help='Measure the initial formation without group refinement')
    parser.add_argument('--no-multi-state', action='store_true',
                        help='Measure the greedy group refinement without multi-state search')
    parser.add_argument('--min-scale',type=float,default=1)
    parser.add_argument('--max-scale',type=float,default=1)
    parser.add_argument('--focal',action='append',default=[],metavar='FIXTURE=INDEX',
                        help='Override the zero-based focal tile index for a fixture')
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
    rows = compare(report[args.series],args.reference_width,args.gap,args.min_scale,
                   args.max_scale,focal,args.target_aspect,not args.no_group_compaction,not args.no_multi_state)
    print(json.dumps({'source_revision':report.get('baseline_revision' if args.series=='baseline' else 'working_tree_revision'),
                      'series':args.series,'gap':args.gap,'target_aspect':args.target_aspect,
                      'score_version':2,'group_compaction':not args.no_group_compaction,
                      'multi_state':not args.no_group_compaction and not args.no_multi_state,
                      'planner_sha256':hashlib.sha256((ROOT/'static/formation-layout.js').read_bytes()).hexdigest(),
                      'min_scale':args.min_scale,
                      'max_scale':args.max_scale,'results':rows},indent=2,ensure_ascii=False,allow_nan=False))


if __name__ == '__main__':
    main()
