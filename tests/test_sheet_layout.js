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

// Exercise both modes of the real observer, including joint layout hosts.
for(const joint of [false,true]){
  const events=new Map(),frames=new Map();
  let nextFrame=0,prepares=0,observerCallback,disconnected=false;
  const view={innerWidth:392,innerHeight:785,
    addEventListener:(name,fn)=>events.set(name,fn),
    removeEventListener:(name,fn)=>{assert.equal(events.get(name),fn);events.delete(name)},
    requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame},
    cancelAnimationFrame:id=>frames.delete(id),
    matchMedia:()=>({matches:false}),
    getComputedStyle:()=>{prepares++;return {display:'grid',gridTemplateColumns:root.clientWidth+'px',columnGap:'8px',rowGap:'8px'}},
    ResizeObserver:class{constructor(fn){observerCallback=fn}observe(){}disconnect(){disconnected=true}}};
  const classes=()=>Object.assign(new Set(),{remove(...names){names.forEach(name=>this.delete(name))}});
  const style=()=>({removeProperty(){},setProperty(){}});
  const root={ownerDocument:{defaultView:view},isConnected:true,children:[],clientWidth:356,
    matches:s=>s==='.ex-grid',getClientRects:()=>[{}],classList:classes(),style:style(),
    addEventListener(){},removeEventListener(){}};
  const tile={parentElement:root,matches:s=>s==='.ex-tile',classList:classes(),style:style(),
    getBoundingClientRect:()=>({width:root.clientWidth,height:180}),querySelector:()=>null};
  root.children=[tile];
  const {observe}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../static/sheet-layout.js'),'utf8')+'\nNEONSheetLayout;',
    {NEONTileLayout:{reset(){},optimize(){},apply(){},choose:choices=>choices[0],
      measure:(tile,widths)=>widths.map(width=>({width,height:179,overflowX:0,slack:0,contentSlack:0,valid:true}))}});
  function flush(){const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn())}
  function resize(width,height){Object.assign(view,{innerWidth:width,innerHeight:height});events.get('resize')();flush()}
  const stop=observe(root,joint?{jointPlanner:pack}:{});
  assert.equal(prepares,1);
  for(const height of [841,785,841,785]){
    resize(392,height);observerCallback();flush();
  }
  assert.equal(prepares,1,'height-only mobile resize must not prepare the grid');
  root.clientWidth=384;resize(420,785);assert.equal(prepares,2);
  root.clientWidth=360;observerCallback();flush();assert.equal(prepares,3,'container geometry must still refresh');
  resize(1920,1080);assert.equal(prepares,4);
  resize(1920,850);assert.equal(prepares,5,'desktop height breakpoints must still refresh');
  resize(1200,850);assert.equal(prepares,6);
  resize(1200,785);assert.equal(prepares,6);
  resize(1201,785);assert.equal(prepares,7);
  stop();assert(disconnected);assert(!events.has('resize'));
  console.log('Sheet viewport resize: PASS ('+(joint?'joint':'packing')+')');
}
