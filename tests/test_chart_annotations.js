'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const port = vm.runInNewContext(fs.readFileSync(path.join(root, 'static/charts.js'), 'utf8')+'\nNEONCharts');
const fixtures = ['', '.ru'].map(s=>JSON.parse(fs.readFileSync(path.join(root, `examples/chart_annotations${s}.json`), 'utf8')).tiles);
for(const tiles of fixtures)for(const t of tiles){
  const m=port.layout(t),a=m.annotations,p=m.plot;
  const x=i=>p.x+p.w*i/(t.labels.length-1);
  const legacy={...t};for(const k of ['regions','events','x_axis','y_axis'])delete legacy[k];
  const old=port.layout(legacy);
  assert.equal(JSON.stringify(m.range),JSON.stringify(old.range));
  assert.equal(JSON.stringify(m.marks.map(s=>s.marks.map(v=>v.value))),JSON.stringify(old.marks.map(s=>s.marks.map(v=>v.value))));
  assert(!old.annotations);
  a.regions.forEach((r,i)=>{
    assert.equal(r.x,x(t.regions[i].start_index));
    assert(Math.abs(r.x+r.w-x(t.regions[i].end_index))<1e-9);
    assert(r.w>0);
  });
  a.events.forEach(e=>{
    assert.equal(e.x,x(e.index));
    if('series_index' in e)assert.equal(e.y,m.marks[e.series_index].marks[e.index].y);
    else assert(!('y' in e));
    assert(e.badgeY<p.y);
  });
  for(const e of a.events)for(const f of a.events)if(e!==f&&e.badgeY===f.badgeY)assert(Math.abs(e.badgeX-f.badgeX)>=26);
  const html=port.render(t);
  assert(html.indexOf('ex-chart-phase ')<html.indexOf('ex-chart-gridline'));
  assert(html.includes('ex-chart-annotations'));
  assert(html.includes('<desc>'));
  assert(html.includes('ex-chart-data'));
}
const attack=structuredClone(fixtures[0][0]);
attack.x_axis='<script>alert(1)</script>';
attack.regions[0].label='<img src=x onerror="alert(1)">';
attack.events[0].detail='<script>alert(1)</script>';
const html=port.render(attack);
assert(!html.includes('<script>')&&!html.includes('<img src='));
assert(html.includes('&lt;script&gt;'));
console.log('Chart annotation layout and escaping: PASS');
