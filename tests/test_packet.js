'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..'),ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root,'static/diagrams.js'),'utf8')+'\nthis.port=NEONDiagrams;',ctx);
const {layout,render,kinds}=ctx.port;
assert(kinds.includes('packet-header'));
function check(tile){
  const m=layout(tile);
  assert.equal(JSON.stringify(m),JSON.stringify(layout(tile)));
  assert.equal(m.rows.length,tile.rows.length);
  assert.equal(m.fixedBytes,tile.row_bits*tile.rows.length/8);
  assert.equal(m.minBytes,m.fixedBytes+(tile.tail?.min_bytes??0));
  assert.equal(m.maxBytes,m.fixedBytes+(tile.tail?.max_bytes??0));
  for(const [i,row] of m.rows.entries()){
    let offset=0;
    for(const f of row){
      assert.equal(f.row,i+1);assert.equal(f.startBit,offset);assert.equal(f.endBit,offset+f.bits-1);
      assert.equal(f.w,f.bits*m.pitch);assert.equal(f.x,row[0].x+offset*m.pitch);
      assert(f.x>=0&&f.y>=0&&f.x+f.w<=m.width&&f.y+f.h<=m.height);
      offset+=f.bits;
    }
    assert.equal(offset,tile.row_bits);
  }
  assert.equal(m.ticks[0].bit,0);assert.equal(m.ticks.at(-1).bit,tile.row_bits-1);
  const html=render(tile);
  assert(html.includes('ex-packet-svg')&&html.includes('<desc>')&&html.includes('ex-packet-legend'));
  assert(!/NaN|Infinity|textLength=|style=/.test(html));
  assert.equal((html.match(/class="ex-packet-field /g)||[]).length,m.rows.flat().length);
  assert.equal((html.match(/class="ex-packet-tail /g)||[]).length,Number(!!tile.tail));
  if(tile.tail){assert.equal(m.tail.w,tile.row_bits*m.pitch);assert(m.tail.y>=m.rows.at(-1)[0].y+m.rows.at(-1)[0].h);assert(m.tail.y+m.tail.h<=m.height);}
  return m;
}
for(const name of ['packet_fixture','packet_fixture.ru']){
  for(const tile of JSON.parse(fs.readFileSync(path.join(root,'examples',name+'.json'))).tiles)check(tile);
}
const tcp=JSON.parse(fs.readFileSync(path.join(root,'examples/packet_fixture.json'))).tiles[0];
assert.equal(layout(tcp).rows[3][1].w/layout(tcp).pitch,3);
assert.equal(layout(tcp).rows[3][2].w/layout(tcp).pitch,9);
const generic={...tcp,row_bits:8,rows:Array.from({length:12},(_,i)=>Array.from({length:8},(_,j)=>({id:`f-${i}-${j}`,bits:1,label:'界'.repeat(80),tone:'blue',detail:'W'.repeat(240)})))};
check(generic);
const attack='<img src=x onerror="alert(1)"><script>alert(1)</script>';
const html=render({...tcp,title:attack,caption:attack,rows:tcp.rows.map(row=>row.map(f=>({...f,label:attack,detail:attack}))),tail:{...tcp.tail,label:attack,detail:attack}});
assert(!html.includes('<img')&&!html.includes('<script>')&&!html.includes('onerror="alert(1)"'));
assert(html.includes('&lt;img')&&html.includes('&quot;alert(1)&quot;'));
console.log('Packet header layout and escaping: PASS');
