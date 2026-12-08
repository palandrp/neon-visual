'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), path = require('node:path');
const root = path.join(__dirname, '..'), context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'static/diagrams.js'), 'utf8') + '\nthis.port=NEONDiagrams;', context);
const {layout, render, kinds} = context.port;
assert(kinds.includes('sequence'));
const fixtures = name => JSON.parse(fs.readFileSync(path.join(root, 'examples', name+'.json'), 'utf8')).tiles;
function check(tile) {
  const model = layout(tile);
  assert.equal(JSON.stringify(model), JSON.stringify(layout(tile)));
  assert.equal(model.participants.length, tile.participants.length);
  assert.equal(model.messages.length, tile.messages.length);
  const lanes = new Map(model.participants.map(p => [p.id,p.x]));
  const checkBox = b => {
    assert(b.x-b.w/2>=0 && b.x+b.w/2<=model.width);
    assert(b.y>=0 && b.y+b.h<=model.height);
  };
  model.participants.forEach(checkBox);
  let end = Math.max(...model.participants.map(p => p.y+p.h));
  for(const m of model.messages) {
    checkBox(m);
    assert(m.y>=end); end=m.y+m.h;
    assert.equal(m.fromX,lanes.get(m.from));
    if(m.kind==='message') {
      assert.equal(m.toX,lanes.get(m.to));
      if(m.outcome==='lost') {
        assert(Math.abs(m.endX-m.fromX)>0 && Math.abs(m.endX-m.fromX)<Math.abs(m.toX-m.fromX));
      } else assert.equal(m.endX,m.toX);
    } else assert.equal(m.fromX,m.toX);
  }
  if(model.status) { checkBox(model.status); assert(model.status.y>end); }
  const html = render(tile, {renderIcon:(id,p)=>{assert(id.startsWith('lucide:'));assert(p.size>0);return '<g class="mock-icon"/>';}});
  assert(!/NaN|Infinity/.test(html));
  assert(html.includes('<desc>') && html.includes('tabindex="0"'));
  const count = pattern => (html.match(pattern)||[]).length;
  assert.equal(count(/class="ex-sequence-arrow(?: ex-sequence-front)?"/g),tile.messages.filter(m=>m.kind==='message').length);
  assert.equal(count(/class="ex-sequence-loss"/g),tile.messages.filter(m=>m.outcome==='lost').length);
  assert.equal(count(/class="ex-sequence-arrowhead"/g),tile.messages.filter(m=>m.kind==='message'&&m.outcome!=='lost').length);
  assert.equal(count(/class="ex-sequence-action /g),tile.messages.filter(m=>m.kind==='action').length);
  assert.equal(count(/class="ex-sequence-action-anchor"/g),tile.messages.filter(m=>m.kind==='action').length);
  assert.equal(count(/class="ex-sequence-arrow ex-sequence-front"/g),tile.messages.filter(m=>m.channel==='front-channel').length);
  assert.equal(count(/class="mock-icon"/g),tile.participants.filter(p=>p.icon).length);
  return model;
}
for(const name of ['sequence_tcp','sequence_tcp.ru','sequence_oauth','sequence_oauth.ru'])for(const tile of fixtures(name))check(tile);
const base=fixtures('sequence_tcp')[0];
for(let n=2;n<=6;n++) {
  const participants=Array.from({length:n},(_,i)=>({id:'p-'+i,label:'Участник '+i,tone:'blue',detail:'界'.repeat(120)}));
  const messages=Array.from({length:24},(_,i)=>({id:'m-'+i,kind:'message',from:'p-'+(i%2?0:n-1),to:'p-'+(i%2?n-1:0),label:'W'.repeat(100),detail:'界'.repeat(360),tone:'cyan',outcome:i%3===0?'lost':'delivered'}));
  check({...base,participants,messages});
}
const attack='<img src=x onerror="alert(1)"><script>alert(1)</script>';
const unsafe=structuredClone(fixtures('sequence_oauth')[0]);
unsafe.title=attack;unsafe.caption=attack;unsafe.participants[0].label=attack;
unsafe.participants[1].detail=attack;unsafe.messages[0].label=attack;
unsafe.messages[1].detail=attack;unsafe.status={label:attack,tone:'green',detail:attack};
const html=render(unsafe);
assert(html.includes('&lt;img') && html.includes('&lt;script'));
assert(!/<(?:img|script)\b/i.test(html));
assert(!html.includes('aria-label="<'));
console.log('Sequence layout and escaping: PASS');
