'use strict';
const NEONCamera = (() => {
  const finite=n=>Number.isFinite(n);
  const positive=n=>finite(n)&&n>0;
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  function create({x=0,y=0,scale=1,width,height,minScale=.01,maxScale=4}={}) {
    if (![x,y].every(finite)||![scale,width,height,minScale,maxScale].every(positive)||
        minScale>maxScale) throw new TypeError('Invalid camera');
    return Object.freeze({x,y,scale:clamp(scale,minScale,maxScale),width,height,minScale,maxScale});
  }
  function point(p) {
    if (!p||![p.x,p.y].every(finite)) throw new TypeError('Invalid point');
    return p;
  }
  function worldToScreen(camera,p) {
    const c=create(camera);point(p);
    return {x:(p.x-c.x)*c.scale+c.width/2,y:(p.y-c.y)*c.scale+c.height/2};
  }
  function screenToWorld(camera,p) {
    const c=create(camera);point(p);
    return {x:c.x+(p.x-c.width/2)/c.scale,y:c.y+(p.y-c.height/2)/c.scale};
  }
  function pan(camera,dx,dy) {
    const c=create(camera);
    if (![dx,dy].every(finite)) throw new TypeError('Invalid pan');
    return create({...c,x:c.x-dx/c.scale,y:c.y-dy/c.scale});
  }
  function zoomAt(camera,factor,anchor) {
    const c=create(camera);
    if (!positive(factor)) throw new TypeError('Invalid zoom factor');
    const p=point(anchor??{x:c.width/2,y:c.height/2});
    const scale=clamp(c.scale*factor,c.minScale,c.maxScale);
    const target=screenToWorld(c,p);
    return create({...c,scale,x:target.x-(p.x-c.width/2)/scale,y:target.y-(p.y-c.height/2)/scale});
  }
  function resize(camera,width,height) {
    return create({...camera,width,height});
  }
  function bounds(rectangles) {
    if (!Array.isArray(rectangles)||!rectangles.length||
        rectangles.some(r=>!r||![r.x,r.y].every(finite)||![r.w,r.h].every(positive))) {
      throw new TypeError('Invalid world rectangles');
    }
    const x=Math.min(...rectangles.map(r=>r.x)),y=Math.min(...rectangles.map(r=>r.y));
    const w=Math.max(...rectangles.map(r=>r.x+r.w))-x;
    const h=Math.max(...rectangles.map(r=>r.y+r.h))-y;
    if (![w,h].every(positive)) throw new TypeError('Invalid world bounds');
    return {x,y,w,h};
  }
  function fit(camera,rect,{padding=24,maxScale=camera.maxScale}={}) {
    const c=create(camera),b=bounds([rect]);
    if (!finite(padding)||padding<0||!positive(maxScale)||maxScale<c.minScale) {
      throw new TypeError('Invalid camera fit');
    }
    const inset=Math.min(padding,Math.max(0,(Math.min(c.width,c.height)-1)/2));
    return create({...c,x:b.x+b.w/2,y:b.y+b.h/2,
      scale:Math.min(maxScale,(c.width-2*inset)/b.w,(c.height-2*inset)/b.h)});
  }
  function transform(camera) {
    const c=create(camera),origin=worldToScreen(c,{x:0,y:0});
    return {x:origin.x,y:origin.y,scale:c.scale};
  }
  return Object.freeze({create,worldToScreen,screenToWorld,pan,zoomAt,resize,bounds,fit,transform});
})();
