'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ctx=vm.createContext({});
for(const name of ['sheet-layout','semantic-layout','joint-layout'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../static',name+'.js'),'utf8'),ctx);
const {joint,sheet,semantic}=vm.runInContext('({joint:NEONJointLayout,sheet:NEONSheetLayout,semantic:NEONSemanticLayout})',ctx);
const variant=(span,height,extra={})=>Object.freeze({span,height,overflowX:0,slack:0,...extra});
const item=(span,height,variants=[],extra={})=>Object.freeze({...variant(span,height),variants:Object.freeze(variants),...extra});
const context={columnWidth:120,columnGap:7};
const sample=Object.freeze([
  item(6,280,[variant(3,130),variant(4,110)]),item(6,80,[variant(3,100),variant(4,80)]),
  item(6,120,[variant(4,120),variant(3,150)],{kind:'architecture'}),item(6,80,[variant(3,80),variant(4,80)])
]);
const baseline=(items,columns,gap,planner)=>planner(items.map(({variants,...t})=>({...t,variant:0})),columns,gap,context);
const score=(items,columns,gap,plan)=>joint.evaluate(items,columns,gap,plan,context);
const packed=baseline(sample,12,7,sheet.pack), plan=joint.compose(sample,12,7,context);
assert(plan.height<packed.height);
assert(plan.placements.some((p,i)=>p.span!==sample[i].span));
assert(score(sample,12,7,plan).cost<score(sample,12,7,packed).cost);
// Variant identity includes internal layout even at the same span.
const sameSpan=[item(6,260,[variant(6,90,{layout:'compact'})]),item(6,80)];
assert.equal(joint.compose(sameSpan,12,7,context).placements[0].layout,'compact');
const mobile=[item(1,40,[variant(1,30)]),item(1,50)];
const mobilePlan=joint.compose(mobile,1,7,context);
assert.equal(mobilePlan.placements[0].y,0);
assert.equal(mobilePlan.placements[1].y,47);
assert.equal(joint.compose([],12,7).height,0);
assert.throws(()=>joint.compose([item(2,50,[variant(13,10)])],12,7),/Invalid tile variant/);
assert.throws(()=>joint.compose([item(2,50,[variant(2,0)])],12,7),/Invalid tile variant/);
assert.throws(()=>joint.compose([item(2,50,[variant(2,10,{slack:-1})])],12,7),/Invalid tile variant/);
// A native plot with a large blank container must compete with a tight width.
const wide=[item(12,240,[variant(4,240,{slack:0})],{slack:205000,kind:'sequence'}),
  item(4,130),item(4,130)];
const tight=joint.compose(wide,12,7,context);
assert.equal(tight.placements[0].span,4);
assert.equal(tight.placements[0].overflowX,0);
assert(score(wide,12,7,tight).slack<score(wide,12,7,baseline(wide,12,7,sheet.pack)).slack);
// A shorter but scrolling graphic must not replace a fully visible one.
const native=[item(4,250,[variant(2,50,{overflowX:400}),variant(6,250)],{kind:'cycle'}),item(6,60)];
assert.equal(joint.compose(native,12,7,context).placements[0].overflowX,0);
// The original width may also scroll; use the best available wider variant.
const widened=[item(2,250,[variant(4,250,{overflowX:90}),variant(6,250)],{overflowX:300,kind:'cycle'}),item(6,60)];
assert.equal(joint.compose(widened,12,7,context).placements[0].span,6);
// Scroll remains available when every candidate requires it.
const narrow=[item(1,100,[variant(1,100,{overflowX:100})],{overflowX:250})];
assert.equal(joint.compose(narrow,1,7,context).placements[0].overflowX,100);
const bad={height:plan.height,placements:plan.placements.map(p=>({...p,column:0,y:0}))};
assert.throws(()=>score(sample,12,7,bad),/Overlapping joint plan/);
// Identical widths and heights: opening a vertical hole raises underfill.
const holes=[item(2,50),item(2,50),item(2,50)];
const make=(coords)=>({height:Math.max(...coords.map(p=>p[1]+50)),placements:coords.map(([column,y])=>({variant:0,span:2,height:50,column,y}))});
assert(score(holes,6,7,make([[0,0],[2,0],[0,107]])).underfill>
       score(holes,6,7,make([[0,0],[2,0],[0,57]])).underfill);
assert(score(holes,6,7,make([[0,0],[0,57],[2,0]])).order>0);

// Equal rectangle area and sheet height: distinguish a cavity from edge space.
const ring=[item(6,40),item(2,60),item(2,60),item(6,40)];
const ringPlan=right=>({height:154,placements:[
  {variant:0,span:6,height:40,column:0,y:0},
  {variant:0,span:2,height:60,column:0,y:47},
  {variant:0,span:2,height:60,column:right,y:47},
  {variant:0,span:6,height:40,column:0,y:114}
]});
const enclosed=score(ring,6,7,ringPlan(4)), open=score(ring,6,7,ringPlan(2));
assert.equal(enclosed.emptyRatio,open.emptyRatio);
assert(Math.abs(enclosed.voidRatio-2*67/(6*154))<1e-12);
assert.equal(enclosed.largestVoid,enclosed.voidRatio);
assert.equal(open.voidRatio,0);
assert.equal(open.largestVoid,0);
// A standard gutter between full-width rows must not count as a cavity.
const rows=[item(6,50),item(6,50)];
const rowScore=score(rows,6,7,baseline(rows,6,7,sheet.pack));
assert.equal(rowScore.voidRatio,0);assert.equal(rowScore.contour,0);
const unequal=[item(3,120),item(3,50)];
assert(score(unequal,6,7,baseline(unequal,6,7,sheet.pack)).contour>0);

let seed=547;
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
for(let i=0;i<48;i++){
  const columns=[1,6,12][i%3],gap=rand(15);
  const items=Object.freeze(Array.from({length:1+rand(24)},(_,j)=>item(1+rand(columns),30+rand(650),
    Array.from({length:3},()=>variant(1+rand(columns),30+rand(650),{overflowX:rand(100),slack:rand(10000)})),
    {kind:j%3?'list':'chart',group:String(rand(3))})));
  const a=baseline(items,columns,gap,sheet.pack),b=baseline(items,columns,gap,semantic.compose);
  const result=joint.compose(items,columns,gap,context);
  assert.equal(JSON.stringify(result),JSON.stringify(joint.compose(items,columns,gap,context)));
  const cost=score(items,columns,gap,result).cost;
  const minima=items.map(t=>Math.min(t.overflowX,...t.variants.map(v=>v.overflowX)));
  for(const baseline of [a,b]){
    if(baseline.placements.every((p,j)=>p.overflowX===minima[j]))
      assert(cost<=score(items,columns,gap,baseline).cost+1e-12);
  }
  for(const [j,p] of result.placements.entries()){
    const expected=p.variant?items[j].variants[p.variant-1]:items[j];
    assert.equal(p.overflowX,minima[j]);
    assert.equal(p.height,expected.height);assert.equal(p.span,expected.span);
    assert(p.column>=0&&p.column+p.span<=columns&&p.y>=0&&p.y+p.height<=result.height);
    for(const q of result.placements.slice(0,j)){
      if(p.column<q.column+q.span&&q.column<p.column+p.span)
        assert(p.y>=q.y+q.height+gap||q.y>=p.y+p.height+gap);
    }
    if(columns===1&&j)assert(p.y>=result.placements[j-1].y+result.placements[j-1].height+gap);
  }
}
console.log(`Joint composition: PASS (width and variant choice, scoring, 48 deterministic cases; ${packed.height} -> ${plan.height} px)`);
