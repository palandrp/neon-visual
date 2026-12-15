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

  function aspectValue(value) {
    if(!Number.isFinite(value) || value<.5 || value>3)
      throw new TypeError('Invalid target aspect');
    return value;
  }

  function hullMetrics(placements, width, height, totalArea, targetAspect) {
    const points=placements.flatMap(p=>[[p.x,p.y],[p.x+p.w,p.y],
      [p.x,p.y+p.h],[p.x+p.w,p.y+p.h]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    function chain(seq) {
      const result=[];
      for(const p of seq) {
        while(result.length>=2 && cross(result.at(-2),result.at(-1),p)<=0)result.pop();
        result.push(p);
      }
      return result.slice(0,-1);
    }
    const hull=[...chain(points),...chain([...points].reverse())];
    let twiceArea=0, perimeter=0;
    const [ox,oy]=hull[0];
    for(let i=0;i<hull.length;i++) {
      const a=hull[i],b=hull[(i+1)%hull.length];
      twiceArea+=(a[0]-ox)*(b[1]-oy)-(b[0]-ox)*(a[1]-oy);
      perimeter+=Math.hypot((a[0]-b[0])/targetAspect,a[1]-b[1]);
    }
    const hullArea=Math.max(totalArea,twiceArea/2),boxArea=width*height;
    return {hullUtilization:totalArea/hullArea,
      ellipticalCircularity:Math.min(1,4*Math.PI*hullArea/targetAspect/(perimeter*perimeter)),
      insideHullSlack:(hullArea-totalArea)/boxArea,
      outsideHullSlack:Math.max(0,1-hullArea/boxArea)};
  }

  function score(placements, focal, width, height, totalArea, targetAspect=1.6) {
    const mid={x:width/2,y:height/2}, diag=Math.hypot(width,height), n=placements.length;
    const focalDistance=2*distance(center(placements[focal]),mid)/diag;
    const emptyRatio=Math.max(0,1-totalArea/(width*height));
    const aspect=Math.abs(Math.log(width/height/targetAspect));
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
    const legacyCost=2.2*emptyRatio+.55*Math.abs(Math.log(width/height))+1.5*focalDistance+.8*radial+
      1.4*route+2.6*order+1.8*directionOrder+.7*anchors;
    const hull=hullMetrics(placements,width,height,totalArea,targetAspect);
    const cost=7*emptyRatio+1.5*aspect+2*focalDistance+.5*radial+
      1.4*route+4*order+2.5*directionOrder+1.0*anchors+3*(1-hull.hullUtilization);
    return {emptyRatio,aspect,focalDistance,radial,route,inversions,order,directionalInversions,
      directionOrder,anchors,legacyCost,...hull,cost};
  }

  function evaluate(items, plan, {gap=0,focalIndex=plan?.focalIndex,targetAspect=1.6}={}) {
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
    return score(plan.placements,focal,plan.width,plan.height,area,aspectValue(targetAspect));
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
      const target={x:radius*(along+across)/Math.SQRT2*Math.sqrt(seed.aspect),
        y:radius*(along-across)/Math.SQRT2/Math.sqrt(seed.aspect)};
      let best=null,bestCost=Infinity;
      function consider(x,y) {
        const p={index:i,x,y,w,h};
        if(placed.some(q=>intersects(p,q,gap)))return;
        const all=[...placed,p],b=bounds(all),c=center(p);
        const compact=b.width*b.height/area;
        const balance=Math.hypot(b.left+b.width/2,b.top+b.height/2)/unit;
        const shape=Math.abs(Math.log(b.width/b.height/seed.aspect));
        let order=0,route=0,direction=0;
        for(const q of placed) {
          const before=p.y<q.y-EPS || (Math.abs(p.y-q.y)<=EPS&&p.x<q.x-EPS);
          if(before!==(i<q.index))order++;
          const qc=center(q);
          if((seed.legacy ? c.x-qc.x+c.y-qc.y<-EPS :
            (c.x-qc.x)/b.width+(c.y-qc.y)/b.height<-EPS)!==(i<q.index))direction++;
          if(Math.abs(i-q.index)===1)route+=distance(c,center(q))/unit;
        }
        const cost=(seed.density??1.5)*compact+(seed.legacy ? .5 : .8)*shape+.9*balance+seed.target*distance(c,target)/unit+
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

  function compact(plan, focal, area, gap, targetAspect, rank) {
    let current=plan;
    let metrics=score(current.placements,focal,current.width,current.height,area,targetAspect);
    for(let pass=0;pass<4;pass++) {
      let changed=false;
      const order=current.placements.filter(p=>p.index!==focal)
        .sort((a,b)=>distance(center(b),center(current.placements[focal]))-
          distance(center(a),center(current.placements[focal]))||a.index-b.index);
      for(const {index} of order) {
        const p=current.placements[index], others=current.placements.filter(q=>q.index!==index);
        const c=center(current.placements[focal]), pc=center(p);
        const xs=new Set([p.x,c.x-p.w/2]),ys=new Set([p.y,c.y-p.h/2]);
        for(const q of others) {
          for(const x of [q.x-p.w-gap,q.x+q.w+gap,q.x,q.x+q.w-p.w])xs.add(x);
          for(const y of [q.y-p.h-gap,q.y+q.h+gap,q.y,q.y+q.h-p.h])ys.add(y);
        }
        let best=current,bestMetrics=metrics;
        for(const x of xs)for(const y of ys) {
          if(Math.abs(x-p.x)<=EPS&&Math.abs(y-p.y)<=EPS)continue;
          const moved={...p,x,y},mc=center(moved);
          const before=(pc.x-c.x)/current.width+(pc.y-c.y)/current.height;
          const after=(mc.x-c.x)/current.width+(mc.y-c.y)/current.height;
          if(before*after<0 && Math.abs(before)> .08 && Math.abs(after)> .08)continue;
          if(others.some(q=>intersects(moved,q,gap)))continue;
          const next=normalize([...others,moved],focal);
          if(next.width*next.height>current.width*current.height+EPS)continue;
          const m=score(next.placements,focal,next.width,next.height,area,targetAspect);
          if(rank(m)>=rank(bestMetrics)-EPS)continue;
          best=next;bestMetrics=m;
        }
        if(best!==current){current=best;metrics=bestMetrics;changed=true;}
      }
      if(!changed)break;
    }
    return current;
  }

  function form(items, {gap=8,focalIndex,targetAspect=1.6}={}) {
    const {focal,area}=input(items,gap,focalIndex);
    aspectValue(targetAspect);
    const candidates=[];
    let legacy=null,legacyCost=Infinity;
    for(const aspect of new Set([1,targetAspect,Math.min(3,targetAspect*1.25)]))for(const order of ['narrative','near','area'])
      for(const flip of [false,true])for(const [target,orderWeight,density] of (aspect===1?[[.45,3],[1,1.5]]:[[.45,3],[1,1.5],[.25,1,5],[.1,.5,8],[.2,5,5]])) {
        const old=aspect===1;
        const plan=build(items,focal,area,gap,{order,flip,target,orderWeight,aspect,legacy:old,density});
        const m=evaluate(items,plan,{gap,focalIndex:focal,targetAspect});
        if(old&&m.legacyCost<legacyCost-EPS){legacy=plan;legacyCost=m.legacyCost;}
        candidates.push({plan,metrics:m});
      }
    let best=legacy;
    const baseline=evaluate(items,legacy,{gap,targetAspect});
    let bestCost=baseline.cost;
    const rowAllowance=Math.ceil(items.length/4);
    const acceptable=m=>m.emptyRatio<=baseline.emptyRatio+EPS &&
      m.directionalInversions<=baseline.directionalInversions &&
      m.focalDistance<=baseline.focalDistance+.04 &&
      m.hullUtilization>=baseline.hullUtilization-EPS &&
      m.inversions<=baseline.inversions+rowAllowance && m.aspect<=baseline.aspect+EPS;
    const pairs=Math.max(1,items.length*(items.length-1)/2);
    const rank=m=>m.cost+20*Math.max(0,m.directionalInversions-baseline.directionalInversions)/pairs+
      16*Math.max(0,m.inversions-baseline.inversions-rowAllowance)/pairs+
      10*Math.max(0,m.focalDistance-baseline.focalDistance-.04)+
      4*Math.max(0,m.aspect-baseline.aspect)+8*Math.max(0,m.emptyRatio-baseline.emptyRatio)+
      8*Math.max(0,baseline.hullUtilization-m.hullUtilization);
    candidates.sort((a,b)=>rank(a.metrics)-rank(b.metrics));
    for(const plan of new Set([legacy,...candidates.slice(0,5).map(c=>c.plan),
      ...candidates.filter(c=>acceptable(c.metrics)).slice(0,3).map(c=>c.plan)])) {
      const next=compact(plan,focal,area,gap,targetAspect,rank);
      const m=evaluate(items,next,{gap,targetAspect});
      for(const [p,metrics] of [[plan,evaluate(items,plan,{gap,targetAspect})],[next,m]])
        if(acceptable(metrics)&&metrics.cost<bestCost-EPS){best=p;bestCost=metrics.cost;}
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
