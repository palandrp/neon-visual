'use strict';
const NEONFormationLayout = (() => {
  const VISUAL = new Set(['graph','cycle','loop','hierarchy','architecture','sequence',
    'packet-header','segmented-range','chart','flow','levels']);
  const EPS = 1e-7;
  const {abs,min,max,hypot,log,sqrt,cos,sin,PI,SQRT2,ceil}=Math;
  const positive = n => Number.isFinite(n) && n >= .001 && n <= 1e6;
  const extent = n => Number.isFinite(n) && n > 0 && n <= 3e8;
  const distance = (a,b) => hypot(a.x-b.x,a.y-b.y);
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
    const left=min(...placed.map(p=>p.x)),top=min(...placed.map(p=>p.y));
    const right=max(...placed.map(p=>p.x+p.w)),bottom=max(...placed.map(p=>p.y+p.h));
    return {left,top,width:right-left,height:bottom-top};
  }

  function normalize(placed, focalIndex, ordered=false) {
    const b=bounds(placed);
    return {width:b.width,height:b.height,focalIndex,placements:(ordered?placed:[...placed].sort((a,b)=>a.index-b.index))
      .map(p=>({...p,x:p.x-b.left,y:p.y-b.top}))};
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
      perimeter+=hypot((a[0]-b[0])/targetAspect,a[1]-b[1]);
    }
    const hullArea=max(totalArea,twiceArea/2),boxArea=width*height;
    return {hullUtilization:totalArea/hullArea,
      ellipticalCircularity:min(1,4*PI*hullArea/targetAspect/(perimeter*perimeter)),
      insideHullSlack:(hullArea-totalArea)/boxArea,
      outsideHullSlack:max(0,1-hullArea/boxArea)};
  }

  function score(placements, focal, width, height, totalArea, targetAspect=1.6, measureHull=true) {
    const mid={x:width/2,y:height/2}, diag=hypot(width,height), n=placements.length;
    const centers=placements.map(center);
    const focalDistance=2*distance(centers[focal],mid)/diag;
    const emptyRatio=max(0,1-totalArea/(width*height));
    const aspect=abs(log(width/height/targetAspect));
    const maxArea=max(...placements.map(p=>p.w*p.h));
    let radial=0,route=0,inversions=0,directionalInversions=0;
    for(const [i,p] of placements.entries()) {
      const c=centers[i],d=2*distance(c,mid)/diag,weight=p.w*p.h/maxArea;
      radial+=weight*d+(1-weight)*max(0,.35-d)*.35;
      if(i)route+=distance(centers[i-1],c)/diag;
      for(let j=0;j<i;j++) {
        const q=placements[j];
        if(p.y<q.y-EPS || (abs(p.y-q.y)<=EPS && p.x<q.x-EPS))inversions++;
        if((c.x-centers[j].x)/width+(c.y-centers[j].y)/height<-EPS)directionalInversions++;
      }
    }
    radial/=n; route/=max(1,n-1);
    const order=inversions/max(1,n*(n-1)/2);
    const directionOrder=directionalInversions/max(1,n*(n-1)/2);
    const first=placements[0],last=placements.at(-1);
    const anchors=(first.x+width-last.x-last.w)/width+(first.y+height-last.y-last.h)/height;
    const legacyCost=2.2*emptyRatio+.55*abs(log(width/height))+1.5*focalDistance+.8*radial+
      1.4*route+2.6*order+1.8*directionOrder+.7*anchors;
    const hull=measureHull?hullMetrics(placements,width,height,totalArea,targetAspect):{hullUtilization:1};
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
          abs(p.w-items[i].w)>EPS || abs(p.h-items[i].h)>EPS ||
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
    const anchor=items[focal], unit=sqrt(area), n=items.length;
    const placed=[{index:focal,x:-anchor.w/2,y:-anchor.h/2,w:anchor.w,h:anchor.h}];
    const indices=items.map((_,i)=>i).filter(i=>i!==focal);
    if(seed.order==='near')indices.sort((a,b)=>abs(a-focal)-abs(b-focal)||a-b);
    if(seed.order==='area')indices.sort((a,b)=>items[b].w*items[b].h-items[a].w*items[a].h||a-b);
    for(const i of indices) {
      const {w,h}=items[i],rank=i/max(1,n-1), angle=PI*rank;
      const side=((i+(seed.flip?1:0))%2?1:-1);
      const along=-cos(angle),across=side*sin(angle);
      const radius=max(unit*.34,(hypot(anchor.w,anchor.h)+hypot(w,h))/3);
      const target={x:radius*(along+across)/SQRT2*sqrt(seed.aspect),
        y:radius*(along-across)/SQRT2/sqrt(seed.aspect)};
      let best=null,bestCost=Infinity;
      const base=bounds(placed),right=max(...placed.map(p=>p.x+p.w)),
        bottom=max(...placed.map(p=>p.y+p.h));
      const centers=placed.map(center);
      function consider(x,y) {
        const xEnd=x+w,yEnd=y+h;
        for(const q of placed)if(x<q.x+q.w+gap-EPS && xEnd+gap>q.x+EPS &&
          y<q.y+q.h+gap-EPS && yEnd+gap>q.y+EPS)return;
        const p={index:i,x,y,w,h};
        const left=min(base.left,x),top=min(base.top,y);
        const b={left,top,width:max(right,x+w)-left,height:max(bottom,y+h)-top},c=center(p);
        const compact=b.width*b.height/area;
        const balance=hypot(b.left+b.width/2,b.top+b.height/2)/unit;
        const shape=abs(log(b.width/b.height/seed.aspect));
        const geometryCost=(seed.density??1.5)*compact+(seed.legacy ? .5 : .8)*shape+.9*balance+
          seed.target*distance(c,target)/unit;
        if(geometryCost>=bestCost-EPS)return;
        let order=0,route=0,direction=0;
        for(let j=0;j<placed.length;j++) {
          const q=placed[j];
          const before=p.y<q.y-EPS || (abs(p.y-q.y)<=EPS&&p.x<q.x-EPS);
          if(before!==(i<q.index))order++;
          const qc=centers[j];
          if((seed.legacy ? c.x-qc.x+c.y-qc.y<-EPS :
            (c.x-qc.x)/b.width+(c.y-qc.y)/b.height<-EPS)!==(i<q.index))direction++;
          if(abs(i-q.index)===1)route+=distance(c,qc)/unit;
        }
        const cost=geometryCost+seed.orderWeight*(order+.7*direction)/placed.length+.5*route;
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
      consider(base.left-w-gap,target.y-h/2);consider(base.left+base.width+gap,target.y-h/2);
      consider(target.x-w/2,base.top-h-gap);consider(target.x-w/2,base.top+base.height+gap);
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
        const base=bounds(others),right=max(...others.map(q=>q.x+q.w)),
          bottom=max(...others.map(q=>q.y+q.h)),boxArea=current.width*current.height;
        const before=(pc.x-c.x)/current.width+(pc.y-c.y)/current.height;
        const xs=new Set([p.x,c.x-p.w/2]),ys=new Set([p.y,c.y-p.h/2]);
        for(const q of others) {
          for(const x of [q.x-p.w-gap,q.x+q.w+gap,q.x,q.x+q.w-p.w])xs.add(x);
          for(const y of [q.y-p.h-gap,q.y+q.h+gap,q.y,q.y+q.h-p.h])ys.add(y);
        }
        let best=current,bestMetrics=metrics;
        for(const x of xs)for(const y of ys) {
          if(abs(x-p.x)<=EPS&&abs(y-p.y)<=EPS)continue;
          if((max(right,x+p.w)-min(base.left,x))*
             (max(bottom,y+p.h)-min(base.top,y))>boxArea+EPS)continue;
          const moved={index:p.index,x,y,w:p.w,h:p.h},mc=center(moved);
          const after=(mc.x-c.x)/current.width+(mc.y-c.y)/current.height;
          if(before*after<0 && abs(before)> .08 && abs(after)> .08)continue;
          if(others.some(q=>intersects(moved,q,gap)))continue;
          const placed=current.placements.slice();placed[index]=moved;
          const next=normalize(placed,focal,true);
          if(next.width*next.height>current.width*current.height+EPS)continue;
          // Hull utilization cannot exceed 1; this rank is a lower bound.
          const lower=score(next.placements,focal,next.width,next.height,area,targetAspect,false);
          if(rank(lower)>=rank(bestMetrics)-EPS)continue;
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

  function edgeDistance(a,b) {
    return hypot(max(0,a.x-b.x-b.w,b.x-a.x-a.w),
      max(0,a.y-b.y-b.h,b.y-a.y-a.h));
  }

  function groups(placements, focal, gap) {
    const result=new Map();
    function add(indices) {
      if(indices.length===0 || indices.length===placements.length || indices.includes(focal))return;
      indices.sort((a,b)=>a-b);
      result.set(indices.join(','),indices);
    }
    for(let i=0;i<placements.length;i++) {
      for(let size=1;size<=3 && i+size<=placements.length;size++)
        add(Array.from({length:size},(_,j)=>i+j));
      const p=placements[i];
      const near=placements.filter(q=>q.index!==i && q.index!==focal).map(q=>({index:q.index,
        distance:edgeDistance(p,q)})).sort((a,b)=>a.distance-b.distance||a.index-b.index);
      for(const q of near.slice(0,2))if(q.distance<=gap*2+EPS)add([i,q.index]);
      if(near.length>=2 && near[1].distance<=gap*2+EPS)add([i,near[0].index,near[1].index]);
    }
    // Move entire outer bands, including tiles separated by small internal gaps.
    for(const [axis,size] of [['x','w'],['y','h']])for(const p of placements) {
      add(placements.filter(q=>q[axis]+q[size]<=p[axis]+EPS).map(q=>q.index));
      add(placements.filter(q=>q[axis]>=p[axis]+p[size]-EPS).map(q=>q.index));
    }
    return [...result.values()];
  }

  function squeeze(placements, axis, size, other, otherSize, gap, bias) {
    const ordered=[...placements].sort((a,b)=>a[axis]-b[axis]||a.index-b.index);
    const earliest=[],latest=[];
    function overlaps(a,b) {
      return a[other]<b[other]+b[otherSize]+gap-EPS &&
        a[other]+a[otherSize]+gap>b[other]+EPS;
    }
    let extent=0;
    for(const [i,p] of ordered.entries()) {
      let position=0;
      for(let j=0;j<i;j++)if(overlaps(p,ordered[j]))
        position=max(position,earliest[j]+ordered[j][size]+gap);
      earliest.push(position);
      extent=max(extent,position+p[size]);
    }
    for(let i=ordered.length-1;i>=0;i--) {
      const p=ordered[i];
      let position=extent-p[size];
      for(let j=i+1;j<ordered.length;j++)if(overlaps(p,ordered[j]))
        position=min(position,latest[j]-p[size]-gap);
      latest[i]=position;
    }
    return ordered.map((p,i)=>({...p,[axis]:earliest[i]+bias*(latest[i]-earliest[i])}));
  }

  function groupNeighbors(current, focal, gap, consider) {
    const anchor=center(current.placements[focal]);
    for(const [axis,size,other,otherSize] of [['x','w','y','h'],['y','h','x','w']])
      for(const bias of [0,.5,1]) {
        const squeezed=squeeze(current.placements,axis,size,other,otherSize,gap,bias);
        for(const fraction of [.5,1])consider(squeezed.map(p=>({...p,
          [axis]:current.placements[p.index][axis]+fraction*(p[axis]-current.placements[p.index][axis])})));
      }
    // Exchange inverted origins of two non-focal tiles when both still fit.
    for(const [i,p] of current.placements.entries())for(const q of current.placements.slice(i+1)) {
      if(p.index===focal || q.index===focal || (p.y<q.y-EPS || (abs(p.y-q.y)<=EPS&&p.x<=q.x)))continue;
      for(const centered of [false,true]) {
        const a={...p,x:q.x+(centered?(q.w-p.w)/2:0),y:q.y+(centered?(q.h-p.h)/2:0)};
        const b={...q,x:p.x+(centered?(p.w-q.w)/2:0),y:p.y+(centered?(p.h-q.h)/2:0)};
        const fixed=current.placements.filter(t=>t.index!==i&&t.index!==q.index);
        if(intersects(a,b,gap)||fixed.some(t=>intersects(a,t,gap)||intersects(b,t,gap)))continue;
        consider([...fixed,a,b]);
      }
    }
    for(const indices of groups(current.placements,focal,gap)) {
      const selected=new Set(indices),moving=indices.map(i=>current.placements[i]);
      const fixed=current.placements.filter(p=>!selected.has(p.index));
      const b=bounds(moving),offsets=[];
      for(const [axis,size,other,otherSize] of [['x','w','y','h'],['y','h','x','w']]) {
        const shifts=new Set();
        const groupCenter=axis==='x'?b.left+b.width/2:b.top+b.height/2;
        shifts.add(anchor[axis]-groupCenter);
        for(const p of moving)for(const q of fixed) {
          // Contact and edge alignment along the moving axis.
          if(p[other]<q[other]+q[otherSize]+gap-EPS &&
            p[other]+p[otherSize]+gap>q[other]+EPS) {
            shifts.add(q[axis]-p[axis]-p[size]-gap);
            shifts.add(q[axis]+q[size]+gap-p[axis]);
          }
          shifts.add(q[axis]-p[axis]);
          shifts.add(q[axis]+q[size]-p[axis]-p[size]);
        }
        offsets.push([...shifts].filter(d=>abs(d)>EPS).sort((a,b)=>abs(a)-abs(b)||a-b).slice(0,8));
        for(const delta of shifts) {
          if(abs(delta)<=EPS)continue;
          const moved=moving.map(p=>({...p,[axis]:p[axis]+delta}));
          if(moved.some(p=>fixed.some(q=>intersects(p,q,gap))))continue;
          consider([...fixed,...moved]);
        }
      }
      if(indices.length<=3)for(const dx of offsets[0])for(const dy of offsets[1]) {
        const moved=moving.map(p=>({...p,x:p.x+dx,y:p.y+dy}));
        if(moved.some(p=>fixed.some(q=>intersects(p,q,gap))))continue;
        consider([...fixed,...moved]);
      }
    }
  }

  function refineGroups(plan, focal, area, gap, targetAspect) {
    let current=plan;
    const initial=score(plan.placements,focal,plan.width,plan.height,area,targetAspect);
    let metrics=initial;
    const eligible=m=>m.emptyRatio<=initial.emptyRatio+EPS &&
      m.focalDistance<=initial.focalDistance+EPS && m.route<=initial.route+EPS &&
      m.inversions<=initial.inversions && m.directionalInversions<=initial.directionalInversions &&
      m.aspect<=initial.aspect+EPS && m.anchors<=initial.anchors+.01;
    const rank=m=>m.cost+2*m.order+2*m.directionOrder;
    const preservesTopology=topologyGuard(plan,focal,area,gap);
    for(let pass=0;pass<6;pass++) {
      let best=current,bestMetrics=metrics;
      function consider(placements) {
        const next=normalize(placements,focal);
        if(next.width*next.height>plan.width*plan.height+EPS) return;
        if(!preservesTopology(next))return;
        const lower=score(next.placements,focal,next.width,next.height,area,targetAspect,false);
        if(!eligible(lower)||rank(lower)>=rank(bestMetrics)-EPS)return;
        const m=score(next.placements,focal,next.width,next.height,area,targetAspect);
        if(m.hullUtilization<initial.hullUtilization-EPS || m.cost>initial.cost+EPS ||
          rank(m)>=rank(bestMetrics)-EPS)return;
        if(next.placements.some((p,i)=>next.placements.slice(0,i).some(q=>intersects(p,q,gap))))return;
        best=next;bestMetrics=m;
      }
      groupNeighbors(current,focal,gap,consider);
      if(best===current)break;
      current=best;metrics=bestMetrics;
    }
    return current;
  }

  function reinsertNeighbors(plan, focal, gap, consider) {
    const placed=plan.placements;
    for(const p of placed) {
      const others=placed.filter(q=>q.index!==p.index);
      const neighbors=[placed[p.index-1],placed[p.index+1]].filter(Boolean).map(center);
      const target=p.index===focal?{x:plan.width/2,y:plan.height/2}:
        {x:neighbors.reduce((s,q)=>s+q.x,0)/neighbors.length,
          y:neighbors.reduce((s,q)=>s+q.y,0)/neighbors.length};
      const axes=[];
      for(const [axis,size] of [['x','w'],['y','h']]) {
        const contacts=[...new Set(others.flatMap(q=>[q[axis]-p[size]-gap,
          q[axis]+q[size]+gap,q[axis],q[axis]+q[size]-p[size]]))];
        const ideal=target[axis]-p[size]/2;
        contacts.sort((a,b)=>abs(a-ideal)-abs(b-ideal)||a-b);
        axes.push([...new Set([p[axis],ideal,...contacts.slice(0,12)])]);
      }
      for(const x of axes[0])for(const y of axes[1]) {
        const moved={...p,x,y};
        if((abs(x-p.x)<=EPS&&abs(y-p.y)<=EPS)||others.some(q=>intersects(moved,q,gap)))continue;
        consider([...others,moved]);
      }
    }
  }

  // Flood the coordinate-compressed free space after absorbing normal gutters.
  function cavities(plan, gap) {
    const {width,height,placements}=plan, padding=gap/2+.6;
    const boxes=placements.map(p=>[max(0,p.x-padding),max(0,p.y-padding),
      min(width,p.x+p.w+padding),min(height,p.y+p.h+padding)]);
    const xs=[...new Set([0,width,...boxes.flatMap(b=>[b[0],b[2]])])].sort((a,b)=>a-b);
    const ys=[...new Set([0,height,...boxes.flatMap(b=>[b[1],b[3]])])].sort((a,b)=>a-b);
    const nx=xs.length-1,ny=ys.length-1,seen=new Uint8Array(nx*ny),queue=new Int32Array(nx*ny);
    for(const [x1,y1,x2,y2] of boxes)
      for(let y=ys.indexOf(y1);y<ys.indexOf(y2);y++)
        seen.fill(1,y*nx+xs.indexOf(x1),y*nx+xs.indexOf(x2));
    function flood(start) {
      if(seen[start])return 0;
      let head=0,tail=0,area=0;
      function visit(i) {if(!seen[i]){seen[i]=1;queue[tail++]=i;}}
      visit(start);
      while(head<tail) {
        const i=queue[head++],x=i%nx,y=(i-x)/nx;
        area+=(xs[x+1]-xs[x])*(ys[y+1]-ys[y]);
        if(x>0)visit(i-1);
        if(x+1<nx)visit(i+1);
        if(y>0)visit(i-nx);
        if(y+1<ny)visit(i+nx);
      }
      return area;
    }
    for(let x=0;x<nx;x++){flood(x);flood((ny-1)*nx+x);}
    for(let y=0;y<ny;y++){flood(y*nx);flood(y*nx+nx-1);}
    let total=0,largest=0;
    for(let i=0;i<seen.length;i++)if(!seen[i]) {
      const hole=flood(i);total+=hole;largest=max(largest,hole);
    }
    return {voidRatio:total/(width*height),largestVoid:largest/(width*height)};
  }

  function topologyGuard(plan, focal, area, gap) {
    const anchor=center(plan.placements[focal]),slack=.025*sqrt(area);
    const limits=plan.placements.slice(1).map((p,i)=>max(2*gap,edgeDistance(plan.placements[i],p))+slack);
    const diagonal=p=>(p.x-anchor.x)/plan.width+(p.y-anchor.y)/plan.height;
    const sides=plan.placements.map(p=>diagonal(center(p)));
    return next=>{
      const c=center(next.placements[focal]);
      return !next.placements.slice(1).some((p,i)=>edgeDistance(next.placements[i],p)>limits[i]+EPS) &&
        !next.placements.some((p,i)=>{
          const z=center(p),after=(z.x-c.x)/plan.width+(z.y-c.y)/plan.height;
          return sides[i]*after<0 && abs(sides[i])>.08 && abs(after)>.08;
        });
    };
  }

  function refineStates(seed, initial, focal, area, gap, targetAspect) {
    if(seed.placements.length<2)return seed;
    const measure=(p,hull=true)=>score(p.placements,focal,p.width,p.height,area,targetAspect,hull);
    const base=measure(seed),original=measure(initial),holes=cavities(seed,gap);
    const guards=[topologyGuard(seed,focal,area,gap),topologyGuard(initial,focal,area,gap)];
    const rank=m=>m.cost+2*m.order+2*m.directionOrder;
    const keys=['emptyRatio','aspect','focalDistance','route','inversions','directionalInversions','cost'];
    const eligible=m=>keys.every(k=>m[k]<=min(base[k],original[k])+EPS) &&
      m.hullUtilization>=max(base.hullUtilization,original.hullUtilization)-EPS &&
      m.anchors<=min(base.anchors+.01,original.anchors+.01)+EPS;
    const penalty=m=>8*max(0,m.emptyRatio-base.emptyRatio)+2*max(0,m.aspect-base.aspect)+
      5*max(0,m.focalDistance-base.focalDistance)+4*max(0,m.route-base.route)+
      4*max(0,m.order-base.order)+4*max(0,m.directionOrder-base.directionOrder);
    const priority=m=>rank(m)+penalty(m);
    const key=p=>p.placements.map(t=>`${t.x.toFixed(7)},${t.y.toFixed(7)}`).join(';');
    const seen=new Set([key(seed)]);
    let frontier=[{plan:seed,metrics:base}],best=seed,bestMetrics=base;
    const unit=sqrt(area);
    const distinct=(a,b)=>a.placements.some((p,i)=>
      hypot(p.x-b.placements[i].x,p.y-b.placements[i].y)>unit*.015);
    // Each objective retains its own shortlist to avoid filling the frontier
    // with small variations of the same placement.
    const objectives=[s=>s.priority,s=>s.metrics.emptyRatio+.15*s.priority,
      s=>-s.metrics.hullUtilization+.1*s.priority,
      s=>s.metrics.order+s.metrics.directionOrder+.1*s.priority,
      s=>s.metrics.focalDistance+s.metrics.route+.1*s.priority];
    for(let depth=0;depth<4 && frontier.length;depth++) {
      const shortlists=objectives.map(()=>[]);
      for(const state of frontier) {
        function consider(placements) {
          const next=normalize(placements,focal);
          if(next.width*next.height>seed.width*seed.height*1.15+EPS)return;
          if(next.placements.some((p,i)=>next.placements.slice(0,i).some(q=>intersects(p,q,gap))))return;
          const lower=measure(next,false);
          if(lower.focalDistance>base.focalDistance+.15 || lower.route>base.route+.10 ||
             lower.order>base.order+.10 || lower.directionOrder>base.directionOrder+.10 ||
             lower.aspect>base.aspect+.25)return;
          const estimate={metrics:lower,priority:priority(lower)};
          if(rank(lower)>=rank(bestMetrics)-EPS && shortlists.every((list,i)=>
            list.length>=4 && objectives[i](estimate)>=objectives[i](list.at(-1))-EPS))return;
          const id=key(next);
          if(seen.has(id))return;
          seen.add(id);
          const m=measure(next);
          if(eligible(m) && rank(m)<rank(bestMetrics)-EPS && guards.every(guard=>guard(next))) {
            const v=cavities(next,gap);
            if(v.voidRatio<=holes.voidRatio+EPS && v.largestVoid<=holes.largestVoid+EPS) {
              best=next;bestMetrics=m;
            }
          }
          const candidate={plan:next,metrics:m,priority:priority(m)};
          if(candidate.priority>rank(base)+1)return;
          for(const [i,list] of shortlists.entries()) {
            const objective=objectives[i],value=objective(candidate);
            if(list.length>=4 && value>=objective(list.at(-1))-EPS)continue;
            const similar=list.findIndex(s=>!distinct(s.plan,next));
            if(similar>=0) {
              if(value>=objective(list[similar])-EPS)continue;
              list.splice(similar,1);
            }
            list.push(candidate);
            list.sort((a,b)=>objective(a)-objective(b));
            if(list.length>4)list.pop();
          }
        }
        groupNeighbors(state.plan,focal,gap,consider);
        reinsertNeighbors(state.plan,focal,gap,consider);
      }
      frontier=[];
      for(const list of shortlists) {
        const candidate=list.find(s=>frontier.every(t=>distinct(t.plan,s.plan)));
        if(candidate)frontier.push(candidate);
      }
    }
    return best;
  }

  function form(items, {gap=8,focalIndex,targetAspect=1.6,groupCompaction=true,multiState=true}={}) {
    const {focal,area}=input(items,gap,focalIndex);
    aspectValue(targetAspect);
    if(typeof groupCompaction!=='boolean')throw new TypeError('Invalid group compaction flag');
    if(typeof multiState!=='boolean')throw new TypeError('Invalid multi-state flag');
    const candidates=[];
    let legacy=null,legacyCost=Infinity;
    for(const aspect of new Set([1,targetAspect,min(3,targetAspect*1.25)]))for(const order of ['narrative','near','area'])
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
    const rowAllowance=ceil(items.length/4);
    const acceptable=m=>m.emptyRatio<=baseline.emptyRatio+EPS &&
      m.directionalInversions<=baseline.directionalInversions &&
      m.focalDistance<=baseline.focalDistance+.04 &&
      m.hullUtilization>=baseline.hullUtilization-EPS &&
      m.inversions<=baseline.inversions+rowAllowance && m.aspect<=baseline.aspect+EPS;
    const pairs=max(1,items.length*(items.length-1)/2);
    const rank=m=>m.cost+20*max(0,m.directionalInversions-baseline.directionalInversions)/pairs+
      16*max(0,m.inversions-baseline.inversions-rowAllowance)/pairs+
      10*max(0,m.focalDistance-baseline.focalDistance-.04)+
      4*max(0,m.aspect-baseline.aspect)+8*max(0,m.emptyRatio-baseline.emptyRatio)+
      8*max(0,baseline.hullUtilization-m.hullUtilization);
    candidates.sort((a,b)=>rank(a.metrics)-rank(b.metrics));
    for(const plan of new Set([legacy,...candidates.slice(0,5).map(c=>c.plan),
      ...candidates.filter(c=>acceptable(c.metrics)).slice(0,3).map(c=>c.plan)])) {
      const next=compact(plan,focal,area,gap,targetAspect,rank);
      const m=evaluate(items,next,{gap,targetAspect});
      for(const [p,metrics] of [[plan,evaluate(items,plan,{gap,targetAspect})],[next,m]])
        if(acceptable(metrics)&&metrics.cost<bestCost-EPS){best=p;bestCost=metrics.cost;}
    }
    if(!groupCompaction)return best;
    const refined=refineGroups(best,focal,area,gap,targetAspect);
    return multiState?refineStates(refined,best,focal,area,gap,targetAspect):refined;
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
    const scale=max(minScale,min(maxScale,width/plan.width,height/plan.height));
    const w=plan.width*scale,h=plan.height*scale;
    // Scaling changes all distances and dimensions by the same factor.
    // An insufficient viewport does not authorize shrinking below minScale.
    return {width:w,height:h,focalIndex:plan.focalIndex,scale,
      fitsWidth:w<=width+EPS,fitsHeight:h<=height+EPS,
      placements:plan.placements.map(p=>({...p,x:p.x*scale,y:p.y*scale,w:p.w*scale,h:p.h*scale}))};
  }
  // Preserve a separating axis for every pair from the reference formation.
  // New dimensions change the constraint lengths, not their direction.
  function reflowConstraints(reference, gap, mode) {
    const edges={x:[],y:[]};
    for(const [i,p] of reference.entries())for(const q of reference.slice(i+1)) {
      const options=[];
      for(const [axis,size] of [['x','w'],['y','h']]) {
        const [a,b]=p[axis]<=q[axis]?[p,q]:[q,p];
        const slack=b[axis]-a[axis]-a[size]-gap;
        if(slack>=-EPS)options.push({axis,a:a.index,b:b.index,slack});
      }
      options.sort((a,b)=>a.slack-b.slack);
      for(const e of mode==='both'?options:options.slice(0,1))edges[e.axis].push([e.a,e.b]);
    }
    return edges;
  }

  function reflow(reference, placements, gap, constraints, bias) {
    const result=placements.map(p=>({...p}));
    for(const [axis,size] of [['x','w'],['y','h']]) {
      const ordered=[...reference].sort((a,b)=>a[axis]-b[axis]||a.index-b.index);
      const incoming=reference.map(()=>[]),outgoing=reference.map(()=>[]);
      for(const [a,b] of constraints[axis]){incoming[b].push(a);outgoing[a].push(b);}
      const earliest=[],latest=[],actual=[];
      let extent=0;
      const originalExtent=max(...reference.map(p=>p[axis]+p[size]));
      for(const p of ordered) {
        const i=p.index;
        earliest[i]=max(0,...incoming[i].map(a=>earliest[a]+result[a][size]+gap));
        extent=max(extent,earliest[i]+result[i][size]);
      }
      for(const p of [...ordered].reverse()) {
        const i=p.index;
        latest[i]=min(extent-result[i][size],...outgoing[i].map(b=>latest[b]-result[i][size]-gap));
      }
      for(const p of ordered) {
        const i=p.index;
        const low=max(earliest[i],...incoming[i].map(a=>actual[a]+result[a][size]+gap));
        const desired=bias===null?(p[axis]+p[size]/2)*extent/originalExtent-result[i][size]/2:
          earliest[i]+bias*(latest[i]-earliest[i]);
        actual[i]=max(low,min(latest[i],desired));
        result[i][axis]=actual[i];
      }
    }
    return result;
  }

  function variantSets(items) {
    return Array.from(items, item=>{
      const variants=item.variants===undefined?[]:item.variants;
      if(!Array.isArray(variants) || variants.length>10 || Array.from(variants).some(v=>
        !v || !positive(v.w) || !positive(v.h)))throw new TypeError('Invalid geometry variants');
      return [item,...variants];
    });
  }

  function evaluateAdaptive(items, plan, {gap=0,targetAspect=1.6}={}) {
    if(!Number.isInteger(plan?.focalIndex))throw new TypeError('Invalid adaptive plan');
    const {focal,area}=input(items,gap,plan?.focalIndex);
    const variants=variantSets(items);
    if(!Array.isArray(plan?.placements)||plan.placements.length!==items.length)
      throw new TypeError('Invalid adaptive plan');
    const selected=Array.from(plan.placements,(p,i)=>{
      if(!p || !Number.isInteger(p.variant) || !variants[i][p.variant] ||
        (i===focal && p.variant!==0))throw new TypeError('Invalid geometry selection');
      return variants[i][p.variant];
    });
    const m=evaluate(selected,plan,{gap,focalIndex:focal,targetAspect});
    const tileArea=selected.reduce((s,t)=>s+t.w*t.h,0);
    return {...m,...cavities(plan,gap),tileArea,boxArea:plan.width*plan.height,
      tileAreaRatio:tileArea/area,changedTiles:plan.placements.filter(p=>p.variant!==0).length};
  }

  function adapt(items, seed, {gap=8,targetAspect=1.6,allowTradeoff=false}={}) {
    if(typeof allowTradeoff!=='boolean')throw new TypeError('Invalid adaptive tradeoff flag');
    if(!Number.isInteger(seed?.focalIndex))throw new TypeError('Invalid adaptive seed');
    const {focal,area}=input(items,gap,seed?.focalIndex);
    evaluate(items,seed,{gap,focalIndex:focal,targetAspect});
    const variants=variantSets(items);
    const start={...seed,focalIndex:focal,placements:seed.placements.map(p=>({...p,variant:0}))};
    if(!variants.some((v,i)=>i!==focal&&v.length>1))return start;
    const boxArea=seed.width*seed.height;
    const base=score(start.placements,focal,start.width,start.height,area,targetAspect);
    const holes=cavities(start,gap),guard=topologyGuard(start,focal,area,gap);
    const constraints=[reflowConstraints(start.placements,gap,'both'),reflowConstraints(start.placements,gap,'nearest')];
    const keys=['emptyRatio','inversions','directionalInversions','cost'];
    const rank=s=>s.metrics.cost+2*s.metrics.order+2*s.metrics.directionOrder+
      .5*s.boxRatio+4*max(0,s.tileArea/area-1);
    const penalty=m=>8*max(0,m.emptyRatio-base.emptyRatio)+2*max(0,m.aspect-base.aspect)+
      5*max(0,m.focalDistance-base.focalDistance)+4*max(0,m.route-base.route)+
      4*max(0,m.order-base.order)+4*max(0,m.directionOrder-base.directionOrder);
    const priority=s=>rank(s)+penalty(s.metrics);
    const key=p=>p.placements.map(t=>`${t.variant}:${t.x.toFixed(7)},${t.y.toFixed(7)}`).join(';');
    const original={plan:start,metrics:base,tileArea:area,boxRatio:1};
    let best=original,frontier=[original];
    const seen=new Set([key(start)]);
    const objectives=[priority,s=>s.boxRatio+.15*priority(s),s=>-s.metrics.hullUtilization+.1*priority(s)];
    for(let depth=0;depth<4 && frontier.length;depth++) {
      const lists=objectives.map(()=>[]);
      for(const state of frontier) {
        function consider(placements,tileArea) {
          if(tileArea>area*1.10+EPS*area)return;
          const next=normalize(placements,focal);
          const boxRatio=next.width*next.height/boxArea;
          if(boxRatio>1.10+EPS || next.placements.some((p,i)=>
            next.placements.slice(0,i).some(q=>intersects(p,q,gap))))return;
          const lower=score(next.placements,focal,next.width,next.height,tileArea,targetAspect,false);
          if(lower.focalDistance>base.focalDistance+.12 || lower.route>base.route+.10 ||
            lower.order>base.order+.10 || lower.directionOrder>base.directionOrder+.10 ||
            lower.aspect>base.aspect+.25)return;
          const estimate={metrics:lower,tileArea,boxRatio};
          if(rank(estimate)>=rank(best)-EPS && lists.every((list,i)=>
            list.length>=3 && objectives[i](estimate)>=objectives[i](list.at(-1))-EPS))return;
          const id=key(next);
          if(seen.has(id))return;
          seen.add(id);
          const m=score(next.placements,focal,next.width,next.height,tileArea,targetAspect);
          const candidate={plan:next,metrics:m,tileArea,boxRatio};
          if(boxRatio<=1+EPS && (tileArea<=area*(1+EPS) || boxRatio<.995) &&
            next.width*next.height-tileArea<=boxArea-area+EPS*boxArea &&
            next.placements.some(p=>p.variant!==0) && keys.every(k=>m[k]<=base[k]+EPS) &&
            m.aspect<=base.aspect+(allowTradeoff ? .03 : EPS) &&
            m.focalDistance<=base.focalDistance+(allowTradeoff ? .025 : EPS) &&
            m.route<=base.route+(allowTradeoff ? .015 : EPS) &&
            m.hullUtilization>=base.hullUtilization-EPS && m.anchors<=base.anchors+.01+EPS &&
            rank(candidate)<rank(best)-EPS && guard(next)) {
            const v=cavities(next,gap);
            if(v.voidRatio<=holes.voidRatio+EPS && v.largestVoid<=holes.largestVoid+EPS)best=candidate;
          }
          for(const [i,list] of lists.entries()) {
            const objective=objectives[i];
            if(list.length>=3 && objective(candidate)>=objective(list.at(-1))-EPS)continue;
            const similar=list.findIndex(s=>s.plan.placements.every((p,j)=>p.variant===next.placements[j].variant));
            if(similar>=0) {
              if(objective(candidate)>=objective(list[similar])-EPS)continue;
              list.splice(similar,1);
            }
            list.push(candidate);list.sort((a,b)=>objective(a)-objective(b));
            if(list.length>3)list.pop();
          }
        }
        if(depth===0)for(const objective of [v=>v.w*v.h,v=>v.w,v=>v.h]) {
          const chosen=start.placements.map(p=>{
            if(p.index===focal)return p;
            let variant=0;
            for(const [i,v] of variants[p.index].entries())
              if(v.w*v.h<=p.w*p.h*1.15 && objective(v)<objective(variants[p.index][variant]))variant=i;
            const v=variants[p.index][variant];
            return {...p,variant,w:v.w,h:v.h};
          });
          const tileArea=chosen.reduce((sum,p)=>sum+p.w*p.h,0);
          if(chosen.some(p=>p.variant!==0))for(const edges of constraints)for(const bias of [null,0,.5,1])
            consider(reflow(start.placements,chosen,gap,edges,bias),tileArea);
        }
        for(const p of state.plan.placements) {
          if(p.index===focal)continue;
          const others=state.plan.placements.filter(q=>q.index!==p.index),pc=center(p);
          for(const [variant,v] of variants[p.index].entries()) {
            if(variant===p.variant || (v.w===p.w && v.h===p.h) ||
              variants[p.index].slice(0,variant).some(q=>q.w===v.w&&q.h===v.h))continue;
            const tileArea=state.tileArea-p.w*p.h+v.w*v.h;
            if(tileArea>area*1.10+EPS*area)continue;
            const resized={...p,variant,w:v.w,h:v.h};
            const axes=[];
            for(const [axis,size] of [['x','w'],['y','h']]) {
              const ideal=pc[axis]-v[size]/2;
              const contacts=[...new Set(others.flatMap(q=>[q[axis]-v[size]-gap,
                q[axis]+q[size]+gap,q[axis],q[axis]+q[size]-v[size]]))];
              contacts.sort((a,b)=>abs(a-ideal)-abs(b-ideal)||a-b);
              axes.push([...new Set([p[axis],ideal,p[axis]+p[size]-v[size],...contacts.slice(0,8)])]);
            }
            for(const x of axes[0])for(const y of axes[1]) {
              const moved={...resized,x,y};
              if(others.some(q=>intersects(moved,q,gap)))continue;
              consider([...others,moved],tileArea);
            }
            for(const edges of constraints)for(const bias of [null,0,.5,1])
              consider(reflow(start.placements,state.plan.placements.map(q=>q.index===p.index?resized:q),gap,edges,bias),tileArea);
            // Resolve collisions caused by resizing and then close gaps on both axes.
            for(const [axis,size,other,otherSize] of [['x','w','y','h'],['y','h','x','w']])
              for(const bias of [0,.5,1]) {
                const moved=squeeze([...others,resized],axis,size,other,otherSize,gap,bias);
                consider(moved,tileArea);
                consider(squeeze(moved,other,otherSize,axis,size,gap,bias),tileArea);
              }
          }
        }
      }
      frontier=[];
      for(const list of lists) {
        const candidate=list.find(s=>frontier.every(t=>key(t.plan)!==key(s.plan)));
        if(candidate)frontier.push(candidate);
      }
    }
    return best.plan;
  }

  return Object.freeze({form,evaluate,fit,adapt,evaluateAdaptive});
})();
