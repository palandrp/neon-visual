'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {pack}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../static/sheet-layout.js'),'utf8')+'\nNEONSheetLayout;');
const item=(span,height)=>Object.freeze({span,height});
const gap=7;
const sample=Object.freeze([item(6,300),item(6,100),item(6,100),item(6,100)]);
const plan=pack(sample,12,gap);
assert.equal(plan.height,314);
assert.equal(plan.placements[2].column,6);
assert.equal(plan.placements[2].y,107);
assert.equal(plan.placements[3].y,214);
assert.equal(pack([],12,gap).height,0);
assert.throws(()=>pack([item(13,1)],12,gap),/Invalid sheet geometry/);
assert.throws(()=>pack([item(1,0)],12,gap),/Invalid sheet geometry/);
assert.throws(()=>pack([item(1,1)],0,gap),/Invalid sheet geometry/);
assert.throws(()=>pack(Array(25).fill(item(1,1)),12,gap),/Invalid sheet geometry/);

function check(items,columns,gap){
  const result=pack(items,columns,gap), positions=result.placements;
  assert.equal(JSON.stringify(result),JSON.stringify(pack(items,columns,gap)));
  assert.equal(positions.length,items.length);
  let rowWidth=0,rowHeight=0,baseline=0;
  for(const [i,p] of positions.entries()){
    assert.equal(p.span,items[i].span);assert.equal(p.height,items[i].height);
    assert(p.column>=0 && p.column+p.span<=columns && p.y>=0);
    assert(p.y+p.height<=result.height);
    if(i){const prev=positions[i-1];assert(p.y>prev.y || (p.y===prev.y && p.column>=prev.column));}
    for(const q of positions.slice(0,i)){
      if(p.column<q.column+q.span && p.column+p.span>q.column)assert(p.y>=q.y+q.height+gap);
    }
    if(rowWidth+p.span>columns){baseline+=rowHeight+gap;rowWidth=0;rowHeight=0;}
    rowWidth+=p.span;rowHeight=Math.max(rowHeight,p.height);
  }
  assert(result.height<=baseline+rowHeight);
}
let seed=713;
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
for(let i=0;i<1000;i++){
  const columns=[1,6,12][i%3];
  const items=Array.from({length:1+rand(24)},()=>item(1+rand(columns),1+rand(1500)));
  check(items,columns,rand(15));
}
console.log('Sheet packing: PASS (1000 deterministic cases, bounds, order, spacing and height)');
