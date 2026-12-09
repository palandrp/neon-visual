'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..'),ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root,'static/diagrams.js'),'utf8')+'\nthis.port=NEONDiagrams;',ctx);
const {layout,render,kinds}=ctx.port;
assert(kinds.includes('segmented-range'));
const fixture=name=>JSON.parse(fs.readFileSync(path.join(root,'examples',name+'.json'),'utf8')).tiles;
const close=(a,b)=>assert(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function check(tile){
  const m=layout(tile),extra=Number(tile.interval==='inclusive');
  assert.equal(JSON.stringify(m),JSON.stringify(layout(tile)));
  assert.equal(m.segments.length,tile.segments.length);
  const cells=[...m.segments,...m.gaps].sort((a,b)=>a.start-b.start);
  let cursor=m.left;
  for(const s of cells){
    close(s.x,cursor);close(s.w,(s.end+extra-s.start)*m.scale);
    assert(s.w>0&&s.y>=0&&s.y+s.h<=m.height);
    cursor+=s.w;
  }
  close(cursor,m.left+m.plotWidth);
  const html=render(tile);
  assert(!/NaN|Infinity|textLength=|style=/.test(html));
  assert.equal((html.match(/class="ex-range-segment /g)||[]).length,tile.segments.length);
  assert.equal((html.match(/class="ex-range-gap"/g)||[]).length,m.gaps.length);
  assert.equal((html.match(/class="ex-range-continuation"/g)||[]).length,Number(m.before)+Number(m.after));
  assert(html.includes('ex-range-legend')&&html.includes('<desc>'));
}
for(const name of ['range_fixture','range_fixture.ru'])fixture(name).forEach(check);
const [tcp,buffer]=fixture('range_fixture');
const original=layout(tcp);assert(original.before&&original.after);assert.equal(original.gaps.length,0);
assert(original.segments.every(s=>s.w===original.segments[0].w));
const without=layout({...tcp,continuation:'none'});
assert.equal(without.plotWidth,original.plotWidth);assert.equal(without.scale,original.scale);
assert.deepEqual(Array.from(without.segments,s=>s.w),Array.from(original.segments,s=>s.w));
const memory=layout(buffer);assert.equal(memory.gaps.length,1);assert.equal(memory.gaps[0].start,1024);assert.equal(memory.gaps[0].end,1536);
close(memory.segments[2].w,4*memory.segments[1].w);
const edge={...tcp,domain:{start:-1e12,end:1e12},segments:[{...tcp.segments[0],start:-1e12,end:-1e12},{...tcp.segments[1],start:1e12,end:1e12}]};
check(edge);assert(layout(edge).segments[0].w<1);
const attack='<img src=x onerror="alert(1)"><script>alert(1)</script>';
const html=render({...tcp,title:attack,unit:'<script>',caption:attack,segments:tcp.segments.map(s=>({...s,label:attack,detail:attack}))});
assert(!/<img|<script| onerror="/.test(html));assert(html.includes('&lt;img')&&html.includes('&lt;script&gt;'));
console.log('Segmented range layout and escaping: PASS');
