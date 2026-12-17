'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/formation-layout.js'),'utf8'),ctx);
const engine=vm.runInContext('NEONFormationLayout',ctx);
const options={gap:8,targetAspect:1};
const items=[{w:100,h:20,variants:[{w:50,h:40}]},
  {w:100,h:200,variants:[{w:200,h:100}]},{w:100,h:20,variants:[{w:50,h:40}]}];
const seed={width:316,height:200,focalIndex:1,placements:[
  {index:0,x:0,y:90,w:100,h:20},{index:1,x:108,y:0,w:100,h:200},
  {index:2,x:216,y:90,w:100,h:20}]};
const original=JSON.stringify({items,seed});
const plan=engine.adapt(items,seed,options);
const before=engine.evaluateAdaptive(items,{...seed,placements:seed.placements.map(p=>({...p,variant:0}))},options);
const after=engine.evaluateAdaptive(items,plan,options);
assert.equal(after.changedTiles,2);
assert.equal(after.tileArea,before.tileArea);
assert(after.boxArea<before.boxArea*.7);
assert(after.hullUtilization>before.hullUtilization+.1);
assert.equal(plan.placements[1].variant,0);
for(const key of ['emptyRatio','aspect','focalDistance','route','inversions','directionalInversions','cost','voidRatio','largestVoid'])
  assert(after[key]<=before[key]+1e-7,`Adaptive geometry regressed ${key}`);
assert.deepEqual(engine.adapt(items,seed,options),plan);
assert.equal(JSON.stringify({items,seed}),original);
const fit=engine.fit(plan,{width:100,height:100,minScale:.1});
assert.equal(fit.placements[0].variant,1);
assert.throws(()=>engine.evaluate(items,plan,options),/Invalid formation placement/);
const noVariants=items.map(({variants,...item})=>item);
const fallback=engine.adapt(noVariants,seed,options);
assert.equal(JSON.stringify(fallback),JSON.stringify({...seed,placements:seed.placements.map(p=>({...p,variant:0}))}));
assert.throws(()=>engine.adapt(items.map((p,i)=>i?p:{...p,variants:[{w:0,h:40}]}),seed,options),/Invalid geometry variants/);
assert.throws(()=>engine.adapt(items.map((p,i)=>i?p:{...p,variants:Array(11).fill({w:10,h:10})}),seed,options),/Invalid geometry variants/);
assert.throws(()=>engine.adapt(items.map((p,i)=>i?p:{...p,variants:null}),seed,options),/Invalid geometry variants/);
assert.throws(()=>engine.adapt(items,seed,{...options,allowTradeoff:1}),/Invalid adaptive tradeoff flag/);
assert.throws(()=>engine.evaluateAdaptive(items,{...plan,placements:plan.placements.map((p,i)=>i?p:{...p,variant:2})},options),/Invalid geometry selection/);
assert.throws(()=>engine.evaluateAdaptive(items,{...plan,placements:plan.placements.map((p,i)=>i===1?{...p,variant:1}:p)},options),/Invalid geometry selection/);
assert.throws(()=>engine.evaluateAdaptive(items,{...plan,placements:plan.placements.map((p,i)=>i?p:{...p,w:51})},options),/Invalid formation placement/);
// A larger measured rectangle cannot win solely by filling unused area.
const inflated=items.map((p,i)=>i===1?p:{...p,variants:[{w:100,h:40}]});
assert.equal(engine.evaluateAdaptive(inflated,engine.adapt(inflated,seed,options),options).changedTiles,0);
// A single tile keeps its focal geometry even with alternative measurements.
const single=[{w:100,h:200,variants:[{w:200,h:100}]}];
const fixed=engine.form(single);
assert.equal(engine.adapt(single,fixed).placements[0].variant,0);
console.log('Adaptive formation: PASS (variant selection, reflow, fallback, topology and input validation)');
