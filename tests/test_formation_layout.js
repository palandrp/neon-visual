'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/formation-layout.js'),'utf8'),ctx);
const engine=vm.runInContext('NEONFormationLayout',ctx);
const data=Object.freeze([
  {w:180,h:120,kind:'list'},{w:280,h:160,kind:'list'},
  {w:400,h:300,kind:'cycle',importance:1},{w:200,h:150,kind:'table'},
  {w:500,h:360,kind:'sequence'},{w:140,h:100,kind:'list'}
].map(Object.freeze));
const plan=engine.form(data);
assert.equal(plan.focalIndex,2);
assert.equal(engine.form(data,{focalIndex:4}).focalIndex,4);
assert.equal(engine.form(data.map(({importance,...t})=>t)).focalIndex,4);
assert.deepEqual(engine.form(data),plan);
assert(Number.isFinite(engine.evaluate(data,plan,{gap:8}).cost));
assert.equal(engine.form([{w:200,h:100}]).width,200);
assert.equal(engine.form([{w:200,h:100}]).height,100);
const fit=engine.fit(plan,{width:plan.width*.7,height:plan.height*.8,minScale:.6,maxScale:1});
assert(Math.abs(fit.scale-.7)<1e-9 && fit.fitsWidth && fit.fitsHeight);
for(const [i,p] of fit.placements.entries())for(const k of ['x','y','w','h'])
  assert(Math.abs(p[k]-plan.placements[i][k]*fit.scale)<1e-9);
const blocked=engine.fit(plan,{width:plan.width*.7,height:plan.height*.8,minScale:.9,maxScale:1});
assert.equal(blocked.scale,.9);assert(!blocked.fitsWidth&&!blocked.fitsHeight);
const scroll=engine.fit(plan,{width:plan.width*2,height:plan.height*.5});
assert.equal(scroll.scale,1);assert(scroll.fitsWidth&&!scroll.fitsHeight);
assert.equal(engine.fit(plan,{width:plan.width*2,height:plan.height*2,maxScale:1.5}).scale,1.5);
assert.throws(()=>engine.form([]),/Invalid formation geometry/);
assert.throws(()=>engine.form([{w:0,h:1}]),/Invalid formation geometry/);
assert.throws(()=>engine.form([{w:2,h:1,importance:NaN}]),/Invalid formation geometry/);
assert.throws(()=>engine.form(data,{gap:-1}),/Invalid formation geometry/);
assert.throws(()=>engine.form(data,{focalIndex:6}),/Invalid focal index/);
assert.throws(()=>engine.fit(plan,{width:100,height:100,minScale:2,maxScale:1}),/Invalid formation fit/);
const overlap={...plan,placements:plan.placements.map(p=>({...p,x:0,y:0}))};
assert.throws(()=>engine.evaluate(data,overlap),/Invalid formation placement/);
assert.throws(()=>engine.fit(overlap,{width:100,height:100}),/Invalid formation fit/);
assert.throws(()=>engine.evaluate(data,{...plan,placements:plan.placements.map((p,i)=>i? p:{...p,w:p.w*.5})}),/Invalid formation placement/);
let state=731;
const rand=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;};
for(let trial=0;trial<24;trial++){
  const items=Array.from({length:1+trial%24},(_,i)=>({w:30+rand(900),h:30+rand(700),kind:i%4?'list':'cycle'}));
  const gap=trial%2?0:8;
  const p=engine.form(items,{gap});
  const q=trial%6===0?engine.form(items,{gap}):p;
  assert.deepEqual(p,q);
  const m=engine.evaluate(items,p,{gap});
  assert(m.emptyRatio>=0 && m.emptyRatio<1);
  assert(p.placements.every((t,i)=>t.index===i&&t.w===items[i].w&&t.h===items[i].h));
  const f=engine.fit(p,{width:1920,height:1080,minScale:.8,maxScale:1.2});
  assert(f.scale>=.8 && f.scale<=1.2);
  assert.equal(f.fitsWidth,f.width<=1920+1e-7);
  assert.equal(f.fitsHeight,f.height<=1080+1e-7);
}
console.log('Formation geometry: PASS (24 geometry sets, focal hints, collision and scale limits)');
