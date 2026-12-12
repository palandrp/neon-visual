'use strict';
const NEONJointLayout = (() => {
  const BEAM = 16;
  const bottom = placements => placements.reduce((h,p)=>Math.max(h,p.y+p.height),0);
  const overlapX = (a,b) => a.column < b.column+b.span && b.column < a.column+a.span;

  // Treat normal gutters as part of each tile footprint. Flood-fill empty
  // cells from the sheet perimeter to distinguish cavities from edge space.
  function shape(placed, columns, gap) {
    const height=bottom(placed);
    if (!height) return {voidRatio:0,largestVoid:0,contour:0};
    const footprints=placed.map(p=>({left:p.column,right:p.column+p.span,
      top:Math.max(0,p.y-gap/2),bottom:Math.min(height,p.y+p.height+gap/2)}));
    const edges=[...new Set([0,height,...footprints.flatMap(p=>[p.top,p.bottom])])].sort((a,b)=>a-b);
    const rows=edges.length-1, cells=new Uint8Array(rows*columns);
    const tops=Array(columns).fill(height), bottoms=Array(columns).fill(0);
    for(const p of footprints) {
      const first=edges.indexOf(p.top), last=edges.indexOf(p.bottom);
      for(let c=p.left;c<p.right;c++) {
        tops[c]=Math.min(tops[c],p.top); bottoms[c]=Math.max(bottoms[c],p.bottom);
        for(let r=first;r<last;r++) cells[r*columns+c]=1;
      }
    }
    function flood(start) {
      if(cells[start]) return 0;
      const queue=[start]; cells[start]=2; let area=0;
      for(let i=0;i<queue.length;i++) {
        const k=queue[i], r=Math.floor(k/columns), c=k%columns;
        area+=edges[r+1]-edges[r];
        for(const next of [c>0?k-1:-1,c+1<columns?k+1:-1,r>0?k-columns:-1,r+1<rows?k+columns:-1]) {
          if(next>=0 && !cells[next]) { cells[next]=2; queue.push(next); }
        }
      }
      return area;
    }
    for(let r=0;r<rows;r++) { flood(r*columns); flood(r*columns+columns-1); }
    for(let c=0;c<columns;c++) { flood(c); flood((rows-1)*columns+c); }
    let total=0, largest=0, contour=0;
    for(let k=0;k<cells.length;k++) if(!cells[k]) {
      const area=flood(k); total+=area; largest=Math.max(largest,area);
    }
    for(let c=1;c<columns;c++) contour+=Math.abs(tops[c]-tops[c-1])+Math.abs(bottoms[c]-bottoms[c-1]);
    return {voidRatio:total/(columns*height),largestVoid:largest/(columns*height),
      contour:contour/(2*Math.max(1,columns-1)*height)};
  }

  function setup(items, columns, gap, context) {
    if (!Array.isArray(items)) throw new TypeError('Invalid joint items');
    const base = items.map(({variants,...item})=>item);
    const semantic = NEONSemanticLayout.scorer(base,columns,gap,context);
    const columnWidth = context.columnWidth ?? 160, columnGap = context.columnGap ?? gap;
    const pitch = columnWidth+columnGap, width = columns*pitch-columnGap;
    const reference = Math.max(1,semantic.referenceHeight);
    const area = t => (t.span*pitch-columnGap)*t.height;
    const baseArea = base.map(area), maxArea = Math.max(1,...baseArea);
    const choices = items.map((item,i)=>{
      const original = {...base[i],variant:0};
      if (!Array.isArray(item.variants) || item.variants.length>10 ||
          [item.overflowX??0,item.slack??0].some(n=>!Number.isFinite(n)||n<0)) throw new TypeError('Invalid tile variants');
      return [original,...item.variants.map((v,j)=>{
        if (!Number.isInteger(v.span) || v.span<1 || v.span>columns ||
            !Number.isFinite(v.height) || v.height<=0 ||
            !Number.isFinite(v.overflowX) || v.overflowX<0 ||
            !Number.isFinite(v.slack) || v.slack<0) throw new TypeError('Invalid tile variant');
        const {span,height,overflowX,slack,layout}=v;
        return {...base[i],span,height,overflowX,slack,layout,variant:j+1};
      })];
    });

    function evaluate(placed, complete, refine=complete) {
      const n=placed.length, h=bottom(placed);
      if (!n) return {cost:0,heightRatio:0,focus:0,route:0,groups:0,anchors:0,order:0,underfill:0,emptyRatio:0,radial:0,overflow:0,slack:0,widthChange:0,voidRatio:0,largestVoid:0,contour:0};
      const metrics=semantic.score(placed,complete);
      let inversions=0, overflow=0, slack=0, radial=0, widthChange=0, used=0;
      const ends=Array(columns).fill(0), occupied=Array(columns).fill(0), counts=Array(columns).fill(0);
      const targetHeight=complete?h:Math.max(h,reference);
      for (const [i,p] of placed.entries()) {
        overflow+=(p.overflowX||0)/width;
        slack+=(p.slack||0)/(width*reference);
        widthChange+=Math.abs(p.span-base[i].span)/columns;
        const distance=Math.abs((p.column*pitch+(p.span*pitch-columnGap)/2)/width-.5)+
          Math.abs((p.y+p.height/2)/Math.max(1,targetHeight)-.5);
        // Use reference sizes so shrinking a tile cannot change its semantic rank.
        const weight=baseArea[i]/maxArea;
        radial+=weight*distance+(1-weight)*Math.max(0,.35-distance)*.35;
        for(let j=0;j<i;j++) {
          const q=placed[j];
          if(p.y<q.y || (p.y===q.y && p.column<q.column)) inversions++;
        }
        used+=area(p);
        for(let c=p.column;c<p.column+p.span;c++){
          ends[c]=Math.max(ends[c],p.y+p.height);occupied[c]+=p.height;counts[c]++;
        }
      }
      // Empty space below the top edge and between tiles, excluding row gaps.
      // This is a column-wise estimate, not a test for topologically closed holes.
      const unused=ends.reduce((sum,end,c)=>sum+Math.max(0,end-occupied[c]-Math.max(0,counts[c]-1)*gap),0);
      const underfill=unused/(columns*reference), order=inversions/Math.max(1,base.length*(base.length-1)/2);
      const emptyRatio=Math.max(0,1-used/(width*h));
      radial/=base.length; widthChange/=base.length;
      // All terms are dimensionless and refer to the same original geometry.
      const cost=metrics.cost+1.2*metrics.focus+.5*radial+1.5*underfill+
        2.5*order+2.0*overflow+.45*slack+.12*widthChange+.45*emptyRatio;
      const geometry=refine?shape(placed,columns,gap):{voidRatio:0,largestVoid:0,contour:0};
      return {...metrics,order,underfill,emptyRatio,radial,overflow,slack,widthChange,...geometry,
        cost:cost+2.4*geometry.voidRatio+.8*geometry.largestVoid+1.2*geometry.contour};
    }
    return {base,choices,evaluate,focalIndex:semantic.focalIndex};
  }

  // The first collision-free origin at or after a lower bound in one column.
  function firstY(placed, item, column, start, gap) {
    let y=start;
    const p={...item,column};
    for (const q of placed) {
      if(!overlapX(p,q))continue;
      if (y+item.height+gap<=q.y) break;
      if (y<q.y+q.height+gap) y=q.y+q.height+gap;
    }
    return y;
  }

  // Reserve a central position and reinsert the tiles that obstruct it.
  // Unaffected placements retain their geometry and narrative indices.
  function focalPlans(eligible, incumbent, focalIndex, columns, gap, context) {
    if (focalIndex<0 || eligible.length<6 || columns<4) return [];
    const original=incumbent.placements, height=incumbent.height;
    const columnGap=context.columnGap??gap, pitch=(context.columnWidth??160)+columnGap;
    const width=columns*pitch-columnGap;
    const center=p=>({x:(p.column*pitch+(p.span*pitch-columnGap)/2)/width,
      y:(p.y+p.height/2)/height});
    const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
    const central={x:.5,y:.5}, focal=original[focalIndex];
    const originalDistance=distance(center(focal),central);
    if(originalDistance<.035) return [];
    const collision=(p,q)=>overlapX(p,q)&&p.y<q.y+q.height+gap&&q.y<p.y+p.height+gap;
    const seeds=[];
    for(const item of eligible[focalIndex]) for(let column=0;column+item.span<=columns;column++) {
      const target=Math.max(0,Math.round((height-item.height)/2));
      const ys=new Set([target,focal.y,...original.flatMap(q=>[q.y+q.height+gap,q.y-item.height-gap])]);
      for(const y of ys) {
        if(y<0||y+item.height>height)continue;
        const p={...item,column,y}, focus=distance(center(p),central);
        if(focus>=originalDistance-.01)continue;
        const displaced=original.map((q,i)=>i!==focalIndex&&collision(p,q)?i:-1).filter(i=>i>=0);
        if(displaced.length>3)continue;
        const cost=focus+.035*displaced.length+.02*Math.abs(item.span-focal.span)/columns;
        seeds.push({p,displaced,cost});
      }
    }
    seeds.sort((a,b)=>a.cost-b.cost);
    const plans=[], seen=new Map();
    const shortlist=seeds.filter(({displaced})=>{
      const key=displaced.join(','), count=seen.get(key)??0;
      seen.set(key,count+1);
      return count<3;
    }).slice(0,24);
    for(const {p,displaced} of shortlist) {
      const order=[...displaced].sort((a,b)=>original[b].span*original[b].height-original[a].span*original[a].height||a-b);
      const placed=original.map((q,i)=>i===focalIndex?p:displaced.includes(i)?null:q);
      let beam=[{placed,cost:0}];
      for(const i of order) {
        const next=[], previous=original[i], target=center(previous);
        for(const state of beam) {
          const rest=state.placed.filter(Boolean).sort((a,b)=>a.y-b.y);
          for(const item of eligible[i]) for(let column=0;column+item.span<=columns;column++) {
            const probe={...item,column};
            const desired=Math.max(0,Math.round(target.y*height-item.height/2));
            const ys=new Set([firstY(rest,item,column,0,gap),firstY(rest,item,column,desired,gap),
              ...rest.filter(q=>overlapX(probe,q)).map(q=>q.y-item.height-gap),height-item.height]);
            for(const y of ys) {
              if(y<0||y+item.height>height)continue;
              const q={...probe,y};
              if(rest.some(r=>collision(q,r)))continue;
              const c=center(q);
              let inversions=0;
              for(const [j,r] of state.placed.entries()) if(r) {
                if((i<j&&(y>r.y||y===r.y&&column>r.column))||
                   (i>j&&(y<r.y||y===r.y&&column<r.column)))inversions++;
              }
              const anchorCost=i===0?column/columns+y/height:i===original.length-1?
                (columns-column-item.span)/columns+(height-y-item.height)/height:0;
              const cost=state.cost+distance(c,target)+.6*inversions/Math.max(1,rest.length)+
                2*anchorCost+.12*Math.abs(item.span-previous.span)/columns;
              if(next.length===4 && cost>=next.at(-1).cost)continue;
              const placed=state.placed.map((r,j)=>i===j?q:r);
              next.push({placed,cost}); next.sort((a,b)=>a.cost-b.cost);
              if(next.length>4)next.pop();
            }
          }
        }
        beam=next;
        if(!beam.length)break;
      }
      for(const state of beam)if(state.placed.every(Boolean))plans.push(state.placed);
    }
    return plans;
  }

  function compose(items, columns, gap, context={}) {
    const {base,choices,evaluate,focalIndex}=setup(items,columns,gap,context);
    // Geometry must not introduce avoidable internal scrolling.
    const eligible=choices.map(options=>{
      const minimum=Math.min(...options.map(t=>t.overflowX??0));
      return options.filter(t=>(t.overflowX??0)===minimum);
    });
    if (!base.length) return {height:0,placements:[]};
    const initial=eligible.map((options,i)=>options.reduce((best,t)=>
      Math.abs(t.span-base[i].span)<Math.abs(best.span-base[i].span)?t:best));
    const compact=NEONSheetLayout.pack(initial,columns,gap);
    const semantic=NEONSemanticLayout.compose(initial,columns,gap,context);
    let best=[compact,semantic].reduce((a,b)=>evaluate(a.placements,true,false).cost<=evaluate(b.placements,true,false).cost?a:b);
    if (columns===1) return best;
    let beam=[{placements:[],cost:0}];
    for(const [i,options] of eligible.entries()){
      const complete=i===eligible.length-1,next=[];
      for(const state of beam){
        const prev=state.placements.at(-1), sorted=[...state.placements].sort((a,b)=>a.y-b.y);
        for(const item of options) for(let column=0;column+item.span<=columns;column++){
          const ordered=prev?prev.y+(column<prev.column?Math.max(1,gap):0):0;
          for(const y of new Set([firstY(sorted,item,column,0,gap),
                                   firstY(sorted,item,column,ordered,gap)])){
            const placements=[...state.placements,{...item,column,y}];
            next.push({placements,cost:evaluate(placements,complete,false).cost});
          }
        }
      }
      next.sort((a,b)=>a.cost-b.cost);
      // Identical paths can arise through different parent states. Keep distinct plans.
      const keys=new Set();beam=[];
      for(const state of next){
        const key=state.placements.map(p=>`${p.variant}:${p.column}:${p.y}`).join(';');
        if(keys.has(key))continue;
        keys.add(key);beam.push(state);if(beam.length===BEAM)break;
      }
      // Keep a baseline prefix even when its partial score is poor.
      const prefix=best.placements.slice(0,i+1);
      beam.push({placements:prefix,cost:evaluate(prefix,complete,false).cost});
    }
    // Evaluate topology on complete candidates, not every partial beam state.
    let bestCost=Infinity;
    function consider(placements) {
      const cost=evaluate(placements,true).cost;
      if(cost<bestCost) { bestCost=cost; best={height:bottom(placements),placements}; }
    }
    consider(compact.placements); consider(semantic.placements);
    for(const state of beam) consider(state.placements);

    // Refine complete plans with local changes to width, layout and position.
    // Score topology only for shortlisted placements.
    for (let pass=0;pass<2;pass++) {
      const original=best.placements, shortlist=[];
      const oldCost=bestCost, limit=best.height+gap;
      for(const [i,current] of original.entries()) {
        const rest=original.filter((_,j)=>i!==j).sort((a,b)=>a.y-b.y);
        for(const item of eligible[i]) {
          for(let column=0;column+item.span<=columns;column++) {
            const end=Math.max(0,best.height-item.height);
            const ys=new Set([firstY(rest,item,column,0,gap),
              firstY(rest,item,column,current.y,gap),end]);
            for(const y of ys) {
              if(item.variant===current.variant&&column===current.column&&y===current.y ||
                  y+item.height>limit) continue;
              const p={...item,column,y};
              if(rest.some(q=>overlapX(p,q)&&p.y<q.y+q.height+gap&&q.y<p.y+p.height+gap))continue;
              const placements=original.map((q,j)=>i===j?p:q);
              const cost=evaluate(placements,true,false).cost;
              if(shortlist.length===BEAM && cost>=shortlist.at(-1).cost)continue;
              shortlist.push({placements,cost});shortlist.sort((a,b)=>a.cost-b.cost);
              if(shortlist.length>BEAM)shortlist.pop();
            }
          }
        }
      }
      for(const state of shortlist) consider(state.placements);
      if(bestCost>=oldCost)break;
    }
    const incumbent=evaluate(best.placements,true);
    for(const placements of focalPlans(eligible,best,focalIndex,columns,gap,context)) {
      const candidate=evaluate(placements,true);
      if(candidate.focus<incumbent.focus && candidate.voidRatio<=incumbent.voidRatio+1e-12 &&
          candidate.emptyRatio<=incumbent.emptyRatio+1e-12 && candidate.radial<=incumbent.radial+1e-12 &&
          candidate.order<=incumbent.order+.03) consider(placements);
    }
    return best;
  }

  function evaluate(items, columns, gap, plan, context={}) {
    const m=setup(items,columns,gap,context);
    if (!Array.isArray(plan?.placements) || plan.placements.length!==items.length) throw new TypeError('Invalid joint plan');
    const placed=plan.placements.map((p,i)=>{
      const option=m.choices[i][p.variant];
      if(!Number.isInteger(p.variant) || !option || p.span!==option.span || p.height!==option.height || !Number.isInteger(p.column) ||
          p.column<0 || p.column+p.span>columns || !Number.isFinite(p.y) || p.y<0) throw new TypeError('Invalid joint plan');
      return {...option,column:p.column,y:p.y};
    });
    for(const [i,p] of placed.entries()) for(const q of placed.slice(0,i)){
      if(overlapX(p,q)&&p.y<q.y+q.height+gap&&q.y<p.y+p.height+gap)throw new TypeError('Overlapping joint plan');
    }
    if(plan.height!==bottom(placed))throw new TypeError('Invalid joint height');
    return m.evaluate(placed,true);
  }
  return Object.freeze({compose,evaluate});
})();
