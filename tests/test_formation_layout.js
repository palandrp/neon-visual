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
const single=[{w:200,h:100}];
const rectangle=engine.form(single,{targetAspect:2});
const hm=engine.evaluate(single,rectangle,{targetAspect:2});
assert.equal(hm.aspect,0);
assert.equal(hm.hullUtilization,1);
assert.equal(hm.insideHullSlack,0);
assert.equal(hm.outsideHullSlack,0);
assert(Math.abs(hm.ellipticalCircularity-Math.PI/4)<1e-12);
const pair=[{w:2,h:1},{w:2,h:1}];
const diagonal={width:4,height:2,focalIndex:0,placements:[
  {index:0,x:0,y:0,w:2,h:1},{index:1,x:2,y:1,w:2,h:1}]};
const dm=engine.evaluate(pair,diagonal,{targetAspect:2});
assert(Math.abs(dm.hullUtilization-2/3)<1e-12);
assert(Math.abs(dm.insideHullSlack-.25)<1e-12);
assert(Math.abs(dm.outsideHullSlack-.25)<1e-12);
for(const targetAspect of [NaN,Infinity,0,.49,3.01]) {
  assert.throws(()=>engine.form(data,{targetAspect}),/Invalid target aspect/);
  assert.throws(()=>engine.evaluate(data,plan,{targetAspect}),/Invalid target aspect/);
}
for(const targetAspect of [1,1.33,1.78,2]) {
  const p=engine.form(data,{targetAspect});
  const m=engine.evaluate(data,p,{gap:8,targetAspect});
  assert.equal(p.focalIndex,2);
  assert(Number.isFinite(m.cost)&&Number.isFinite(m.legacyCost));
  assert(Math.abs(m.emptyRatio-m.insideHullSlack-m.outsideHullSlack)<1e-9);
}
const extremes=[{w:1e6,h:.001},{w:.001,h:1e6},{w:100,h:200}];
const extremePlan=engine.form(extremes,{gap:8});
assert(Number.isFinite(engine.evaluate(extremes,extremePlan,{gap:8}).cost));
assert.throws(()=>engine.form(data,{groupCompaction:1}),/Invalid group compaction flag/);
const blocks=[{w:200,h:215},{w:234,h:197},{w:88,h:247},{w:306,h:293},
  {w:292,h:355},{w:462,h:285},{w:100,h:91},{w:106,h:265}].map(Object.freeze);
const options={gap:8,focalIndex:2};
const initial=engine.form(blocks,{...options,groupCompaction:false});
const refined=engine.form(blocks,{...options,multiState:false});
const before=engine.evaluate(blocks,initial,options),after=engine.evaluate(blocks,refined,options);
assert(after.emptyRatio<before.emptyRatio-.01);
assert(after.hullUtilization>before.hullUtilization+.01);
assert.deepEqual(engine.form(blocks,{...options,multiState:false}),refined);
assert.equal(refined.focalIndex,initial.focalIndex);
// Distances within a translated pair stay unchanged relative to the focal tile.
const displacement=i=>['x','y'].map(axis=>refined.placements[i][axis]-initial.placements[i][axis]
  -refined.placements[2][axis]+initial.placements[2][axis]);
assert(displacement(0).some(d=>Math.abs(d)>1e-7));
assert(displacement(0).every((d,i)=>Math.abs(d-displacement(1)[i])<1e-7));
function assertRefinement(items,a,b,gap) {
  const before=engine.evaluate(items,a,{gap}),after=engine.evaluate(items,b,{gap});
  for(const key of ['emptyRatio','focalDistance','route','inversions','directionalInversions','aspect','cost'])
    assert(after[key]<=before[key]+1e-7,`Refinement regressed ${key}`);
  assert(after.hullUtilization>=before.hullUtilization-1e-7);
  assert(after.anchors<=before.anchors+.0100001);
  assert.equal(a.focalIndex,b.focalIndex);
  const edgeDistance=(p,q)=>Math.hypot(Math.max(0,p.x-q.x-q.w,q.x-p.x-p.w),
    Math.max(0,p.y-q.y-q.h,q.y-p.y-p.h));
  const slack=.025*Math.sqrt(items.reduce((sum,t)=>sum+t.w*t.h,0));
  for(let i=1;i<items.length;i++)assert(edgeDistance(b.placements[i-1],b.placements[i])<=
    Math.max(2*gap,edgeDistance(a.placements[i-1],a.placements[i]))+slack+1e-7);
}
assertRefinement(blocks,initial,refined,8);
assert.throws(()=>engine.form(data,{multiState:1}),/Invalid multi-state flag/);
assert.deepEqual(engine.form(blocks,{...options,groupCompaction:false,multiState:true}),initial);
const branching=Object.freeze([{w:276,h:183},{w:410,h:243},{w:196,h:151},
  {w:446,h:345},{w:408,h:147},{w:218,h:263},{w:496,h:109},
  {w:266,h:223},{w:192,h:97}].map(Object.freeze));
const branchOptions={gap:8,focalIndex:3};
const greedy=engine.form(branching,{...branchOptions,multiState:false});
const searched=engine.form(branching,branchOptions);
assertRefinement(branching,greedy,searched,8);
assert(engine.evaluate(branching,searched,branchOptions).cost<
  engine.evaluate(branching,greedy,branchOptions).cost-.02);
assert.deepEqual(engine.form(branching,branchOptions),searched);
let state=731;
const rand=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;};
for(let trial=0;trial<24;trial++){
  const items=Array.from({length:1+trial%24},(_,i)=>({w:30+rand(900),h:30+rand(700),kind:i%4?'list':'cycle'}));
  const gap=trial%2?0:8;
  const p=engine.form(items,{gap});
  const q=trial%6===0?engine.form(items,{gap}):p;
  assert.deepEqual(p,q);
  const m=engine.evaluate(items,p,{gap});
  assertRefinement(items,engine.form(items,{gap,groupCompaction:false}),p,gap);
  assertRefinement(items,engine.form(items,{gap,multiState:false}),p,gap);
  assert(m.emptyRatio>=0 && m.emptyRatio<1);
  assert(m.hullUtilization>0 && m.hullUtilization<=1);
  assert(Math.abs(m.emptyRatio-m.insideHullSlack-m.outsideHullSlack)<1e-8);
  assert(p.placements.every((t,i)=>t.index===i&&t.w===items[i].w&&t.h===items[i].h));
  const f=engine.fit(p,{width:1920,height:1080,minScale:.8,maxScale:1.2});
  assert(f.scale>=.8 && f.scale<=1.2);
  assert.equal(f.fitsWidth,f.width<=1920+1e-7);
  assert.equal(f.fitsHeight,f.height<=1080+1e-7);
}
console.log('Formation geometry: PASS (24 geometry sets, focal hints, group and multi-state refinement, collision and scale limits)');
