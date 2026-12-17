'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {choose}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../static/tile-layout.js'),'utf8')+'\nNEONTileLayout;');
const candidate=(fields={})=>Object.freeze({width:600,height:200,overflowX:0,slack:0,valid:true,...fields});
assert.equal(choose([]),null);
assert.equal(choose([candidate({valid:false})]),null);
const tall=candidate({height:300}),short=candidate({height:120}),scroll=candidate({height:60,overflowX:1}),invalid=candidate({height:10,valid:false});
assert.equal(choose([tall,short,scroll,invalid]),short);
assert.equal(choose([candidate({slack:20}),candidate({slack:1})]).slack,1);
assert.equal(choose([tall,tall]),tall);
assert.throws(()=>choose([tall,candidate({width:800})]),/one width/);
console.log('Tile candidate selection: PASS');

// Standalone tile layout must not force optimization during mobile chrome changes.
{
  const events=new Map(),frames=new Map();
  let nextFrame=0,observerCallback,disconnected=false,reads=0,width=0;
  const view={innerWidth:392,innerHeight:785,
    addEventListener:(name,fn)=>events.set(name,fn),
    removeEventListener:(name,fn)=>{assert.equal(events.get(name),fn);events.delete(name)},
    requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame},
    cancelAnimationFrame:id=>frames.delete(id),
    ResizeObserver:class{constructor(fn){observerCallback=fn}observe(){}disconnect(){disconnected=true}}};
  const doc={defaultView:view},root={children:[],ownerDocument:doc};
  const tile={ownerDocument:doc,parentElement:root,matches:s=>s==='.ex-tile',
    get offsetWidth(){reads++;return width},
    contains:()=>false,querySelectorAll:()=>[],classList:{remove(){}},style:{removeProperty(){}}};
  root.children=[tile];
  const {observe}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../static/tile-layout.js'),'utf8')+'\nNEONTileLayout;');
  function flush(){const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn())}
  function resize(w,h){Object.assign(view,{innerWidth:w,innerHeight:h});events.get('resize')();flush()}
  const stop=observe(root);
  assert.equal(reads,2);
  for(const height of [841,785,841,785])resize(392,height);
  assert.equal(reads,2);
  observerCallback();flush();assert.equal(reads,3,'unchanged tile size must only be measured');
  resize(420,785);assert.equal(reads,5);
  resize(1920,1080);assert.equal(reads,7);
  resize(1920,850);assert.equal(reads,9);
  stop();assert(disconnected);assert(!events.has('resize'));
  console.log('Tile viewport resize: PASS');
}
