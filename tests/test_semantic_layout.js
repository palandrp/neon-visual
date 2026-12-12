'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ctx=vm.createContext({});
for(const name of ['sheet-layout','semantic-layout'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../static',name+'.js'),'utf8'),ctx);
const {pack,compose,evaluate}=vm.runInContext('({...NEONSheetLayout,...NEONSemanticLayout})',ctx);
const context={columnWidth:120,columnGap:7};
const sample=Object.freeze([
  Object.freeze({span:2,height:80,kind:'list'}),
  Object.freeze({span:4,height:140,kind:'architecture'}),
  Object.freeze({span:2,height:80,kind:'list'})
]);
const baseline=pack(sample,12,7), semantic=compose(sample,12,7,context);
assert.equal(semantic.height,baseline.height);
assert.equal(semantic.placements[1].column,4);
assert.equal(semantic.placements[2].column,10);
const old=evaluate(sample,12,7,baseline,context), improved=evaluate(sample,12,7,semantic,context);
assert(improved.focus<old.focus && improved.anchors<old.anchors && improved.cost<old.cost);
// Explicit importance overrides the kind-based default.
const priority=sample.map((t,i)=>({...t,importance:i===0?1:0}));
assert.notEqual(evaluate(priority,12,7,semantic,context).focus,improved.focus);
// Group relationships are independent of the language and tile type.
const grouped=sample.map((t,i)=>({...t,group:i===1?'other':'same'}));
assert(evaluate(grouped,12,7,semantic,context).groups>0);
assert.equal(improved.groups,0);
const related=[{span:2,height:123,group:'g',kind:'list'},{span:4,height:69},
  {span:2,height:79,kind:'chart'},{span:4,height:65,group:'g'},
  {span:2,height:103},{span:4,height:65}];
const withoutHints=compose(related.map(({group,...t})=>t),12,7);
const withHints=compose(related,12,7);
assert(evaluate(related,12,7,withHints).groups<evaluate(related,12,7,withoutHints).groups);
assert.equal(compose([],12,7).height,0);
assert.equal(JSON.stringify(compose([{span:1,height:20},{span:1,height:30}],1,7)),
  JSON.stringify(pack([{span:1,height:20},{span:1,height:30}],1,7)));
assert.throws(()=>compose([{span:13,height:20}],12,7),/Invalid sheet geometry/);
assert.throws(()=>compose([{span:1,height:20,importance:2}],12,7),/Invalid composition hints/);
assert.throws(()=>compose(sample,12,7,{columnWidth:0}),/Invalid composition hints/);
assert.throws(()=>compose([{span:1,height:20,group:5}],12,7),/Invalid composition hints/);

let seed=153;
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
for(let i=0;i<150;i++){
  const columns=[1,6,12][i%3],gap=rand(15);
  const items=Object.freeze(Array.from({length:1+rand(24)},(_,j)=>Object.freeze({
    span:1+rand(columns),height:1+rand(1000),kind:j%3?'list':'chart',group:String(rand(4))
  })));
  const base=pack(items,columns,gap),plan=compose(items,columns,gap,context);
  assert.equal(JSON.stringify(plan),JSON.stringify(compose(items,columns,gap,context)));
  assert.equal(plan.placements.length,items.length);
  assert(evaluate(items,columns,gap,plan,context).cost<=evaluate(items,columns,gap,base,context).cost+1e-12);
  for(const [j,p] of plan.placements.entries()){
    for(const [key,value] of Object.entries(items[j]))assert.equal(p[key],value);
    assert(p.column>=0 && p.column+p.span<=columns && p.y>=0 && p.y+p.height<=plan.height);
    if(j){const prev=plan.placements[j-1];assert(p.y>prev.y || (p.y===prev.y && p.column>=prev.column));}
    for(const q of plan.placements.slice(0,j)){
      if(p.column<q.column+q.span && p.column+p.span>q.column)assert(p.y>=q.y+q.height+gap);
    }
  }
}
console.log('Semantic composition: PASS (focus, anchors, hints, 150 deterministic cases and geometry)');
