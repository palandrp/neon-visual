'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/camera.js'),'utf8'),ctx);
const C=vm.runInContext('NEONCamera',ctx);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
let c=C.create({x:-100,y:400,scale:.8,width:1440,height:900});
const p={x:-600,y:1280},s=C.worldToScreen(c,p),back=C.screenToWorld(c,s);
close(p.x,back.x);close(p.y,back.y);
const cursor={x:110,y:780},fixed=C.screenToWorld(c,cursor);
for(let i=0;i<100;i++){
 c=C.zoomAt(c,1.1,cursor);c=C.zoomAt(c,1/1.1,cursor);
 const a=C.screenToWorld(c,cursor);close(a.x,fixed.x);close(a.y,fixed.y);
}
const max=C.zoomAt(c,1e12,cursor),min=C.zoomAt(c,1e-12,cursor);
assert.equal(max.scale,4);assert.equal(min.scale,.01);
for(const zoom of [min,max]){const q=C.screenToWorld(zoom,cursor);close(q.x,fixed.x);close(q.y,fixed.y);}
const moved=C.pan(c,83,-29),m=C.worldToScreen(moved,p);
close(m.x,s.x+83);close(m.y,s.y-29);
const resized=C.resize(c,390,844);close(resized.x,c.x);close(resized.y,c.y);close(resized.scale,c.scale);
const b=C.bounds([{x:-100,y:-300,w:50,h:100},{x:500,y:300,w:200,h:100}]);
assert.equal(JSON.stringify(b),JSON.stringify({x:-100,y:-300,w:800,h:700}));
const fit=C.fit(c,b,{padding:24});
const tl=C.worldToScreen(fit,{x:b.x,y:b.y}),br=C.worldToScreen(fit,{x:b.x+b.w,y:b.y+b.h});
assert.ok(tl.x>=24-1e-7&&tl.y>=24-1e-7&&br.x<=c.width-24+1e-7&&br.y<=c.height-24+1e-7);
const center=C.worldToScreen(fit,{x:b.x+b.w/2,y:b.y+b.h/2});close(center.x,c.width/2);close(center.y,c.height/2);
const tr=C.transform(fit);close(tr.x+fit.scale*p.x,C.worldToScreen(fit,p).x);close(tr.y+fit.scale*p.y,C.worldToScreen(fit,p).y);
const tiny=C.fit(C.resize(c,20,12),b);assert.ok(tiny.scale>0);
assert.throws(()=>C.create({width:0,height:2}),/Invalid camera/);
assert.throws(()=>C.zoomAt(c,0),/Invalid zoom/);
assert.throws(()=>C.bounds([{x:0,y:0,w:-1,h:1}]),/Invalid world/);
assert.throws(()=>C.fit(c,b,{padding:-1}),/Invalid camera fit/);
console.log('Camera transforms, anchored zoom, pan, bounds, resize and limits: PASS');
