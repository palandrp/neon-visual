'use strict';
const NEONFormationLayout = (() => {
  const VISUAL = new Set(['graph','cycle','loop','hierarchy','architecture','sequence',
    'packet-header','segmented-range','chart','flow','levels']);
  const EPS = 1e-7;
  const positive = n => Number.isFinite(n) && n >= .001 && n <= 1e6;
  const extent = n => Number.isFinite(n) && n > 0 && n <= 3e8;
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const center = p => ({x:p.x+p.w/2,y:p.y+p.h/2});
  const intersects = (a,b,gap) => a.x < b.x+b.w+gap-EPS &&
    a.x+a.w+gap > b.x+EPS && a.y < b.y+b.h+gap-EPS && a.y+a.h+gap > b.y+EPS;

  function input(items, gap, focalIndex) {
    if (!Array.isArray(items) || items.length<1 || items.length>24 ||
        !Number.isFinite(gap) || gap<0 || gap>1e4 || items.some(t=>!t ||
          !positive(t.w) || !positive(t.h) || (t.importance!==undefined &&
          (!Number.isFinite(t.importance) || t.importance<0 || t.importance>1))))
      throw new TypeError('Invalid formation geometry');
    if (focalIndex!==undefined && (!Number.isInteger(focalIndex) || focalIndex<0 || focalIndex>=items.length))
      throw new TypeError('Invalid focal index');
    const hinted=items.map((t,i)=>i).filter(i=>items[i].importance>0);
    const visuals=items.map((t,i)=>i).filter(i=>VISUAL.has(items[i].kind));
    const pool=hinted.length?hinted:visuals.length?visuals:items.map((_,i)=>i);
    const area=i=>items[i].w*items[i].h;
    const focal=focalIndex??pool.reduce((a,b)=>{
      const wa=items[a].importance??0,wb=items[b].importance??0;
      return (hinted.length&&wa!==wb)?(wa>wb?a:b):(area(a)>=area(b)?a:b);
    });
    return {focal,area:items.reduce((s,t)=>s+t.w*t.h,0)};
  }

  function bounds(placed) {
    const left=Math.min(...placed.map(p=>p.x)),top=Math.min(...placed.map(p=>p.y));
    const right=Math.max(...placed.map(p=>p.x+p.w)),bottom=Math.max(...placed.map(p=>p.y+p.h));
    return {left,top,width:right-left,height:bottom-top};
  }

  function normalize(placed, focalIndex) {
    const b=bounds(placed);
    return {width:b.width,height:b.height,focalIndex,placements:[...placed]
      .sort((a,b)=>a.index-b.index).map(p=>({...p,x:p.x-b.left,y:p.y-b.top}))};
  }

  function score(placements, focal, width, height, totalArea) {
    const mid={x:width/2,y:height/2}, diag=Math.hypot(width,height), n=placements.length;
    const focalDistance=2*distance(center(placements[focal]),mid)/diag;
    const emptyRatio=Math.max(0,1-totalArea/(width*height));
    const aspect=Math.abs(Math.log(width/height));
    const maxArea=Math.max(...placements.map(p=>p.w*p.h));
    let radial=0,route=0,inversions=0,directionalInversions=0;
    for(const [i,p] of placements.entries()) {
      const d=2*distance(center(p),mid)/diag,weight=p.w*p.h/maxArea;
      radial+=weight*d+(1-weight)*Math.max(0,.35-d)*.35;
      if(i)route+=distance(center(placements[i-1]),center(p))/diag;
      for(let j=0;j<i;j++) {
        const q=placements[j];
        if(p.y<q.y-EPS || (Math.abs(p.y-q.y)<=EPS && p.x<q.x-EPS))inversions++;
        if((center(p).x-center(q).x)/width+(center(p).y-center(q).y)/height<-EPS)directionalInversions++;
      }
    }
    radial/=n; route/=Math.max(1,n-1);
    const order=inversions/Math.max(1,n*(n-1)/2);
    const directionOrder=directionalInversions/Math.max(1,n*(n-1)/2);
    const first=placements[0],last=placements.at(-1);
    const anchors=(first.x+width-last.x-last.w)/width+(first.y+height-last.y-last.h)/height;
    const cost=2.2*emptyRatio+.55*aspect+1.5*focalDistance+.8*radial+
      1.4*route+2.6*order+1.8*directionOrder+.7*anchors;
    return {emptyRatio,aspect,focalDistance,radial,route,inversions,order,directionalInversions,directionOrder,anchors,cost};
  }

  function evaluate(items, plan, {gap=0,focalIndex=plan?.focalIndex}={}) {
    const {focal,area}=input(items,gap,focalIndex);
    if (!plan || !extent(plan.width) || !extent(plan.height) ||
        !Array.isArray(plan.placements) || plan.placements.length!==items.length)
      throw new TypeError('Invalid formation plan');
    for(const [i,p] of plan.placements.entries()) {
      if(!p || p.index!==i || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
          Math.abs(p.w-items[i].w)>EPS || Math.abs(p.h-items[i].h)>EPS ||
          !positive(p.w) || !positive(p.h) || p.x<-EPS || p.y<-EPS ||
          p.x+p.w>plan.width+EPS || p.y+p.h>plan.height+EPS ||
          plan.placements.slice(0,i).some(q=>intersects(p,q,gap)))
        throw new TypeError('Invalid formation placement');
    }
    return score(plan.placements,focal,plan.width,plan.height,area);
  }

  // Place rectangles against existing edges; alternate the side of the
  // narrative diagonal so both halves of the focal region remain usable.
  function build(items, focal, area, gap, seed) {
    const anchor=items[focal], unit=Math.sqrt(area), n=items.length;
    const placed=[{index:focal,x:-anchor.w/2,y:-anchor.h/2,w:anchor.w,h:anchor.h}];
    const indices=items.map((_,i)=>i).filter(i=>i!==focal);
    if(seed.order==='near')indices.sort((a,b)=>Math.abs(a-focal)-Math.abs(b-focal)||a-b);
    if(seed.order==='area')indices.sort((a,b)=>items[b].w*items[b].h-items[a].w*items[a].h||a-b);
    for(const i of indices) {
      const {w,h}=items[i],rank=i/Math.max(1,n-1), angle=Math.PI*rank;
      const side=((i+(seed.flip?1:0))%2?1:-1);
      const along=-Math.cos(angle),across=side*Math.sin(angle);
      const radius=Math.max(unit*.34,(Math.hypot(anchor.w,anchor.h)+Math.hypot(w,h))/3);
      const target={x:radius*(along+across)/Math.SQRT2,y:radius*(along-across)/Math.SQRT2};
      let best=null,bestCost=Infinity;
      function consider(x,y) {
        const p={index:i,x,y,w,h};
        if(placed.some(q=>intersects(p,q,gap)))return;
        const all=[...placed,p],b=bounds(all),c=center(p);
        const compact=b.width*b.height/area;
        const balance=Math.hypot(b.left+b.width/2,b.top+b.height/2)/unit;
        const shape=Math.abs(Math.log(b.width/b.height));
        let order=0,route=0,direction=0;
        for(const q of placed) {
          const before=p.y<q.y-EPS || (Math.abs(p.y-q.y)<=EPS&&p.x<q.x-EPS);
          if(before!==(i<q.index))order++;
          const qc=center(q);
          if(((c.x-qc.x+c.y-qc.y)<-EPS)!==(i<q.index))direction++;
          if(Math.abs(i-q.index)===1)route+=distance(c,center(q))/unit;
        }
        const cost=1.5*compact+.5*shape+.9*balance+seed.target*distance(c,target)/unit+
          seed.orderWeight*(order+.7*direction)/placed.length+.5*route;
        if(cost<bestCost-EPS){best=p;bestCost=cost;}
      }
      for(const q of placed) {
        for(const x of [q.x-w-gap,q.x+q.w+gap])
          for(const y of [q.y,q.y+(q.h-h)/2,q.y+q.h-h,target.y-h/2])consider(x,y);
        for(const y of [q.y-h-gap,q.y+q.h+gap])
          for(const x of [q.x,q.x+(q.w-w)/2,q.x+q.w-w,target.x-w/2])consider(x,y);
      }
      // Intersections of contact coordinates expose cavities missed by edge alignment.
      const xs=new Set(placed.flatMap(q=>[q.x-w-gap,q.x+q.w+gap,q.x,q.x+q.w-w]));
      const ys=new Set(placed.flatMap(q=>[q.y-h-gap,q.y+q.h+gap,q.y,q.y+q.h-h]));
      for(const x of xs)for(const y of ys)consider(x,y);
      // Always provide a feasible edge placement, including unequal rectangles.
      const b=bounds(placed);
      consider(b.left-w-gap,target.y-h/2);consider(b.left+b.width+gap,target.y-h/2);
      consider(target.x-w/2,b.top-h-gap);consider(target.x-w/2,b.top+b.height+gap);
      placed.push(best);
    }
    return normalize(placed,focal);
  }

  function form(items, {gap=8,focalIndex}={}) {
    const {focal,area}=input(items,gap,focalIndex);
    let best=null,bestCost=Infinity;
    for(const order of ['narrative','near','area'])for(const flip of [false,true])
      for(const [target,orderWeight] of [[.45,3],[1.0,1.5]]) {
        const plan=build(items,focal,area,gap,{order,flip,target,orderWeight});
        const cost=evaluate(items,plan,{gap,focalIndex:focal}).cost;
        if(cost<bestCost-EPS){best=plan;bestCost=cost;}
      }
    return best;
  }

  function fit(plan, {width,height,minScale=1,maxScale=1}={}) {
    if(!plan || !extent(plan.width) || !extent(plan.height) ||
       !positive(width) || !positive(height) || !Number.isFinite(minScale) ||
       !Number.isFinite(maxScale) || minScale<=0 || maxScale<minScale || maxScale>10 ||
       !Array.isArray(plan.placements) || !plan.placements.length ||
       plan.placements.length>24 || plan.placements.some((p,i)=>!p || p.index!==i ||
         !positive(p.w) || !positive(p.h) || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
         p.x<-EPS || p.y<-EPS || p.x+p.w>plan.width+EPS || p.y+p.h>plan.height+EPS ||
         plan.placements.slice(0,i).some(q=>intersects(p,q,0))))
      throw new TypeError('Invalid formation fit');
    const scale=Math.max(minScale,Math.min(maxScale,width/plan.width,height/plan.height));
    const w=plan.width*scale,h=plan.height*scale;
    // Scaling changes all distances and dimensions by the same factor.
    // An insufficient viewport does not authorize shrinking below minScale.
    return {width:w,height:h,focalIndex:plan.focalIndex,scale,
      fitsWidth:w<=width+EPS,fitsHeight:h<=height+EPS,
      placements:plan.placements.map(p=>({...p,x:p.x*scale,y:p.y*scale,w:p.w*scale,h:p.h*scale}))};
  }
  return Object.freeze({form,evaluate,fit});
})();
