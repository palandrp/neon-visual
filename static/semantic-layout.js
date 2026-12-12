'use strict';
const NEONSemanticLayout = (() => {
  const VISUAL_KINDS = new Set(['graph','cycle','loop','hierarchy','architecture','sequence',
    'packet-header','segmented-range','chart','flow','levels']);
  const BEAM = 24;
  const bottom = placements => placements.reduce((h,p)=>Math.max(h,p.y+p.height),0);

  function model(items, columns, gap, context) {
    const columnWidth=context.columnWidth ?? 160, columnGap=context.columnGap ?? gap;
    if (!Number.isFinite(columnWidth) || columnWidth<=0 || !Number.isFinite(columnGap) || columnGap<0 ||
        items.some(t=>t.importance!==undefined && (!Number.isFinite(t.importance)||t.importance<0||t.importance>1) ||
          t.group!==undefined && typeof t.group!=='string')) throw new TypeError('Invalid composition hints');
    const pitch=columnWidth+columnGap, width=columns*pitch-columnGap;
    const w=t=>t.span*pitch-columnGap;
    const center=t=>({x:t.column*pitch+w(t)/2,y:t.y+t.height/2});
    const priority=t=>t.importance ?? (VISUAL_KINDS.has(t.kind)?1:0);
    const focal=items.reduce((best,t,i)=>{
      const weight=priority(t)*w(t)*t.height;
      return weight>best.weight?{index:i,weight}:best;
    },{index:-1,weight:0}).index;
    return {pitch,width,w,center,focal};
  }

  function metrics(placements, m, referenceHeight, complete) {
    const h=bottom(placements), scale=Math.max(1,referenceHeight), n=placements.length;
    if (!n) return {heightRatio:0,route:0,groups:0,focus:0,anchors:0,cost:0};
    const distance=(a,b)=>{
      // Distance between rectangles, not centers of unequal-size tiles.
      const x=Math.max(0,a.column*m.pitch-(b.column*m.pitch+m.w(b)),b.column*m.pitch-(a.column*m.pitch+m.w(a)));
      const y=Math.max(0,a.y-b.y-b.height,b.y-a.y-a.height);
      return x/m.width+y/scale;
    };
    let route=0,groups=0,links=0;
    for (let i=1;i<n;i++) {
      const a=placements[i-1],b=placements[i];
      route+=distance(a,b);
      // A backwards jump on a new line is permitted; large jumps are costly.
      route+=Math.max(0,m.center(a).x-m.center(b).x)/m.width*.25;
      if (b.group) {
        // Connect each member to its preceding member of the same group.
        for(let j=i-1;j>=0;j--) if(placements[j].group===b.group) {
          groups+=distance(placements[j],b); links++; break;
        }
      }
    }
    route/=Math.max(1,n-1); groups/=Math.max(1,links);
    const targetHeight=complete?h:Math.max(h,referenceHeight);
    let focus=0;
    if (m.focal>=0 && m.focal<n) {
      const c=m.center(placements[m.focal]);
      focus=Math.abs(c.x/m.width-.5)+Math.abs(c.y/Math.max(1,targetHeight)-.5);
    }
    const first=placements[0],last=placements[n-1];
    let anchors=first.column*m.pitch/m.width+first.y/scale;
    if (complete) anchors+=Math.max(0,m.width-last.column*m.pitch-m.w(last))/m.width+
      Math.max(0,h-last.y-last.height)/scale;
    const heightRatio=h/scale;
    // Height is a preference, not a viewport constraint.
    const cost=3*heightRatio+.9*route+1.1*groups+.65*focus+.85*anchors;
    return {heightRatio,route,groups,focus,anchors,cost};
  }

  function compose(items, columns, gap, context={}) {
    // Use the same geometry validation and retain the ordered packing as a candidate.
    const baseline=NEONSheetLayout.pack(items,columns,gap);
    const m=model(items,columns,gap,context);
    if (items.length<2 || columns===1) return baseline;
    const referenceHeight=baseline.height;
    let beam=[{placements:[],cost:0}];
    for (const [i,item] of items.entries()) {
      const next=[];
      const complete=i===items.length-1;
      for (const state of beam) {
        const placed=state.placements, previous=placed.at(-1);
        const ys=[...new Set([previous?.y??0,...placed.map(p=>p.y+p.height+gap)])].sort((a,b)=>a-b);
        for (const y of ys) {
          if (previous && y<previous.y) continue;
          for (let column=0;column+item.span<=columns;column++) {
            if (previous && y===previous.y && column<previous.column) continue;
            if (placed.some(p=>column<p.column+p.span && column+item.span>p.column &&
                y<p.y+p.height+gap && y+item.height+gap>p.y)) continue;
            const placements=[...placed,{...item,column,y}];
            next.push({placements,cost:metrics(placements,m,referenceHeight,complete).cost});
          }
        }
      }
      // Stable enumeration and a bounded frontier make the search deterministic.
      next.sort((a,b)=>a.cost-b.cost);
      beam=next.slice(0,BEAM);
      // Retain a path through the compact baseline as well as the best partial scores.
      const prefix=baseline.placements.slice(0,i+1);
      if (!beam.some(state=>state.placements.every((p,j)=>p.column===prefix[j].column && p.y===prefix[j].y))) {
        beam.push({placements:prefix,cost:metrics(prefix,m,referenceHeight,complete).cost});
      }
      beam.sort((a,b)=>a.cost-b.cost);
    }
    const best=beam[0];
    const original=metrics(baseline.placements,m,referenceHeight,true);
    const placements=best && best.cost<original.cost ? best.placements : baseline.placements;
    return {height:bottom(placements),placements};
  }

  function evaluate(items, columns, gap, plan, context={}) {
    const baseline=NEONSheetLayout.pack(items,columns,gap);
    if (!Array.isArray(plan?.placements) || plan.placements.length!==items.length) throw new TypeError('Invalid composition plan');
    const placements=plan.placements.map((p,i)=>{
      if (p.span!==items[i].span || p.height!==items[i].height || !Number.isInteger(p.column) ||
          p.column<0 || p.column+p.span>columns || !Number.isFinite(p.y) || p.y<0) throw new TypeError('Invalid composition plan');
      return {...items[i],column:p.column,y:p.y};
    });
    return metrics(placements,model(items,columns,gap,context),baseline.height,true);
  }
  function scorer(items, columns, gap, context={}) {
    const baseline=NEONSheetLayout.pack(items,columns,gap);
    const m=model(items,columns,gap,context);
    return Object.freeze({referenceHeight:baseline.height,focalIndex:m.focal,
      score:(placements,complete=true)=>metrics(placements,m,baseline.height,complete)});
  }
  return Object.freeze({compose,evaluate,scorer});
})();
