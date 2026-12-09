'use strict';
// Public chart port: pure layout and rendering of validated numerical tiles.
const NEONCharts = (() => {
  const kinds = new Set(['chart','metric','gauge','formula']);
  const tones = ['cyan','blue','pink','amber','green','red','neutral'];
  const tone = t => tones.includes(t) ? t : 'neutral';
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => String(Number(n.toPrecision(6)));
  const axisFmt = n => n!==0&&(Math.abs(n)>=1e6||Math.abs(n)<.001)?n.toExponential(2):fmt(n);
  const short = (s,n=13) => Array.from(s).length>n ? Array.from(s).slice(0,n-1).join('')+'…' : s;
  const cls = t => `ex-tone-${tone(t)}`;
  const point = (x,y) => ({x,y});
  function domain(values, zero) {
    let min=Math.min(...values),max=Math.max(...values);
    if(zero){min=Math.min(0,min);max=Math.max(0,max);}
    if(min===max){const delta=Math.abs(min)*.1||1;min-=delta;max+=delta;if(zero&&values.every(v=>v>=0))min=0;if(zero&&values.every(v=>v<=0)&&values.some(v=>v<0))max=0;}
    // Keep the exact domain; ticks are evenly spaced, with actual data units.
    return {min,max};
  }
  // Conservative text metrics for native-size annotation labels.
  const labelWidth = text => Array.from(text).reduce((w,c)=>w+(/[\u0020-\u024f\u0400-\u052f]/u.test(c)?8:16),0);
  function wrapLabel(text, available) {
    const lines=[];let line='';
    for(const word of text.split(/\s+/u)){
      if(line && labelWidth(line+' '+word)>available){lines.push(line);line='';}
      if(line){line+=' '+word;continue;}
      for(const char of word){
        if(line && labelWidth(line+char)>available){lines.push(line);line='';}
        line+=char;
      }
    }
    if(line)lines.push(line);
    return lines;
  }
  function annotationLayout(tile, plot, n) {
    const x=i=>plot.x+plot.w*i/(n-1);
    const yLines=wrapLabel(tile.y_axis||tile.unit,plot.w-12);
    const xLines=tile.x_axis?wrapLabel(tile.x_axis,plot.w-12):[];
    const phaseY=12+yLines.length*17;
    const regions=(tile.regions||[]).map((r,i)=>{
      const left=x(r.start_index),w=x(r.end_index)-left,code=`P${i+1}`;
      const lines=wrapLabel(`${code} ${r.label}`,Math.max(1,w-8));
      return {...r,code,x:left,w,lines:lines.length<=2&&lines.every(l=>labelWidth(l)<=w-8)?lines:labelWidth(code)<=w-6?[code]:[]};
    });
    const eventTop=phaseY+(regions.length?36:0);
    const lanes=[];
    const events=(tile.events||[]).map((e,i)=>({...e,code:`E${i+1}`,x:x(e.index)}));
    for(const e of [...events].sort((a,b)=>a.x-b.x)){
      e.badgeX=Math.max(plot.x+14,Math.min(plot.x+plot.w-14,e.x));
      let lane=lanes.findIndex(last=>e.badgeX-last>=32);
      if(lane<0)lane=lanes.length;
      lanes[lane]=e.badgeX;
      e.badgeY=eventTop+lane*22+10;
    }
    plot.y=eventTop+lanes.length*22+5;
    return {regions,events,phaseY,yLines,xLines};
  }
  function layout(tile) {
    if(!kinds.has(tile.type))return null;
    if(tile.type==='formula')return {kind:'formula',expression:tile.expression,variables:tile.variables};
    if(tile.type==='metric')return {kind:'metric',value:tile.value};
    if(tile.type==='gauge')return {kind:'gauge',ratio:(tile.value-tile.min)/(tile.max-tile.min),min:tile.min,max:tile.max,value:tile.value};
    const kind=tile.chart_type,series=tile.series;
    if(kind==='donut'){
      const total=series[0].values.reduce((a,b)=>a+b,0);let start=0;
      return {kind,total,segments:series[0].values.map((v,i)=>{const part=v/total,segment={label:tile.labels[i],value:v,part,start,tone:tones[i%tones.length]};start+=part;return segment;})};
    }
    if(kind==='heatmap'){
      const n=tile.labels.length, rows=series.length,vals=series.flatMap(s=>s.values),min=Math.min(...vals),max=Math.max(...vals);
      const width=Math.max(440,124+n*56),height=76+rows*42;
      return {kind,width,height,min,max,cells:series.flatMap((s,r)=>s.values.map((v,c)=>({x:116+c*(width-128)/n,y:36+r*42,w:(width-128)/n-3,h:39,value:v,level:min===max?2:Math.min(4,Math.floor((v-min)/(max-min)*5)),r,c}))) };
    }
    const histogram=kind==='histogram', labels=histogram?tile.bin_edges:tile.labels;
    const n=series[0].values.length, bars=kind==='bar'||histogram;
    const annotated=kind==='line'&&['x_axis','y_axis','regions','events'].some(k=>Object.hasOwn(tile,k));
    const margins=annotated?126:110;
    const width=Math.max(480,n*(bars?Math.max(42,series.length*17):27)+margins);
    let height=histogram?220:210;
    const plot={x:annotated?100:86,y:32,w:width-margins,h:145};
    const annotations=annotated?annotationLayout(tile,plot,n):null;
    if(annotations)height=plot.y+plot.h+30+annotations.xLines.length*17;
    const values=histogram?series[0].values.map((v,i)=>v/(labels[i+1]-labels[i])):series.flatMap(s=>s.values);
    const range=domain([...values,...(tile.thresholds||[]).map(t=>t.value)],bars);
    const y=v=>plot.y+plot.h*(1-(v-range.min)/(range.max-range.min));
    const x=i=>histogram?plot.x+plot.w*(labels[i]-labels[0])/(labels.at(-1)-labels[0]):plot.x+plot.w*(bars?(i+.5)/n:i/(n-1));
    const ticks=Array.from({length:5},(_,i)=>{let v=range.min+(range.max-range.min)*i/4;return {value:v,y:y(v)};});
    const allTicks=labels.map((label,i)=>({label,x:x(i)}));
    const xTicks=[allTicks[0]];
    for(const t of allTicks.slice(1,-1)){if(t.x-xTicks.at(-1).x>=96&&allTicks.at(-1).x-t.x>=96)xTicks.push(t);}
    if(allTicks.length>1&&allTicks.at(-1).x-xTicks.at(-1).x>=96)xTicks.push(allTicks.at(-1));
    const marks=series.map((s,j)=>({tone:s.tone,label:s.label,marks:s.values.map((v,i)=>{
      if(histogram){const l=x(i),r=x(i+1),top=y(values[i]);return {x:l,y:top,w:r-l,h:Math.max(0,y(0)-top),value:v,label:`${labels[i]} – ${labels[i+1]}`};}
      if(bars){const step=plot.w/n,bw=step*.78/series.length,top=y(v);return {x:x(i)-step*.39+j*bw,y:Math.min(top,y(0)),w:bw*.94,h:Math.abs(y(0)-top),value:v,label:labels[i]};}
      return {...point(x(i),y(v)),value:v,label:labels[i]};
    })}));
    if(annotations)for(const e of annotations.events){
      if(Object.hasOwn(e,'series_index')){
        const sample=marks[e.series_index].marks[e.index];
        e.y=sample.y;e.value=sample.value;
      }
    }
    return {kind,width,height,plot,range,ticks,xTicks,marks,zero:range.min<=0&&range.max>=0?y(0):null,thresholds:(tile.thresholds||[]).map(t=>({...t,y:y(t.value)})),...(annotations?{annotations}:{})};
  }
  const svgText=(x,y,text,anchor='middle',className='ex-chart-label')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" class="${className}">${esc(text)}</text>`;
  const legend=(items)=>`<div class="ex-chart-legend">${items.map(s=>`<span class="${cls(s.tone)}"><i aria-hidden="true"></i>${esc(s.label)}</span>`).join('')}</div>`;
  function dataTable(tile) {
    const histogram=tile.chart_type==='histogram';
    const labels=histogram?tile.bin_edges.slice(0,-1).map((v,i)=>`${v} – ${tile.bin_edges[i+1]}`):tile.labels;
    return `<details class="ex-chart-data"><summary>Data</summary><div class="ex-chart-scroll" tabindex="0" role="region" aria-label="${esc(tile.title)} data"><table class="ex-table"><thead><tr><th scope="col">${histogram?'Bin':'Category'}</th>${tile.series.map(s=>`<th scope="col">${esc(s.label)}</th>`).join('')}</tr></thead><tbody>${labels.map((l,i)=>`<tr><th scope="row">${esc(l)}</th>${tile.series.map(s=>`<td>${esc(s.values[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
  }
  function svg(model,body,title,description='') {
    return `<div class="ex-chart-scroll" tabindex="0" role="region" aria-label="${esc(title)}"><svg class="ex-chart-svg${model.annotations?' ex-chart-annotated':''}" width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${description?`<desc>${esc(description)}</desc>`:''}${body}</svg></div>`;
  }
  function annotationEntries(tile,m){
    if(!m.annotations)return [];
    const regions=m.annotations.regions.map(r=>({...r,anchor:`${tile.labels[r.start_index]} – ${tile.labels[r.end_index]}`}));
    const events=m.annotations.events.map(e=>({...e,anchor:tile.labels[e.index]+(Object.hasOwn(e,'series_index')?` · ${tile.series[e.series_index].label}: ${e.value} ${tile.unit}`:'')}));
    return [...regions,...events];
  }
  function annotationLegend(entries){
    if(!entries.length)return '';
    return `<ul class="ex-chart-annotations">${entries.map(e=>`<li class="${cls(e.tone)}"><strong>${esc(e.code)} · ${esc(e.label)}</strong> <span class="ex-chart-anchor">${esc(e.anchor)}</span>${e.detail?`<span class="ex-chart-annotation-detail">${esc(e.detail)}</span>`:''}</li>`).join('')}</ul>`;
  }
  function phaseBackground(m){
    if(!m.annotations)return '';
    const p=m.plot,a=m.annotations;
    return a.regions.map(r=>`<g class="ex-chart-phase ${cls(r.tone)}"><rect x="${r.x}" y="${a.phaseY}" width="${r.w}" height="${p.y+p.h-a.phaseY}"/><title>${esc(r.label)}</title></g>`).join('');
  }
  function annotationMarks(m){
    if(!m.annotations)return '';
    const p=m.plot,a=m.annotations;
    let body=a.regions.map(r=>r.lines.map((line,i)=>svgText(r.x+r.w/2,a.phaseY+14+i*14,line,'middle',`ex-chart-phase-label ${cls(r.tone)}`)).join('')).join('');
    body+=a.events.map(e=>`<g class="ex-chart-event ${cls(e.tone)}"><path class="ex-chart-event-line" d="M${e.badgeX} ${e.badgeY+8}L${e.x} ${p.y}V${p.y+p.h}"/>${Object.hasOwn(e,'y')?`<circle class="ex-chart-event-point" cx="${e.x}" cy="${e.y}" r="5"/>`:''}<title>${esc(e.label)}</title></g>`).join('');
    body+=a.events.map(e=>`<g class="ex-chart-event ${cls(e.tone)}"><rect class="ex-chart-event-badge" x="${e.badgeX-13}" y="${e.badgeY-8}" width="26" height="17" rx="3"/>${svgText(e.badgeX,e.badgeY+5,e.code,'middle','ex-chart-event-label')}</g>`).join('');
    body+=a.yLines.map((line,i)=>svgText(p.x,15+i*17,line,'start','ex-chart-axis-caption')).join('');
    body+=a.xLines.map((line,i)=>svgText(p.x+p.w/2,p.y+p.h+35+i*17,line,'middle','ex-chart-axis-caption')).join('');
    return body;
  }
  function render(tile) {
    const m=layout(tile);if(!m)return '';
    if(m.kind==='formula')return `<div class="ex-chart-formula"><p>${esc(m.expression)}</p><dl>${m.variables.map(v=>`<dt>${esc(v.symbol)}</dt><dd>${esc(v.meaning)}</dd>`).join('')}</dl></div>${caption(tile)}`;
    let content='';
    if(m.kind==='metric'||m.kind==='gauge'){
      content=`<div class="ex-chart-metric"><strong>${esc(tile.value)} <small>${esc(tile.unit)}</small></strong><span>${esc(tile.label)}</span></div>`;
      if(m.kind==='gauge')content+=`<svg class="ex-chart-gauge" viewBox="0 0 320 20" role="img" aria-label="${esc(`${tile.value} ${tile.unit}; range ${m.min} to ${m.max}`)}"><rect class="ex-chart-track" x="1" y="2" width="318" height="16" rx="4"/><rect class="ex-chart-fill" x="1" y="2" width="${318*m.ratio}" height="16" rx="4"/></svg><div class="ex-chart-range"><span>${esc(m.min)}</span><span>${esc(m.max)}</span></div>`;
    }else if(m.kind==='donut'){
      const circumference=2*Math.PI*64;
      content=`<div class="ex-chart-donut"><svg viewBox="0 0 160 160" role="img" aria-label="${esc(tile.title)}"><title>${esc(tile.title)}</title><circle class="ex-chart-ring-track" cx="80" cy="80" r="64"/>${m.segments.filter(s=>s.part>0).map(s=>`<circle class="ex-chart-ring ${cls(s.tone)}" cx="80" cy="80" r="64" stroke-dasharray="${s.part*circumference} ${Math.max(0,1-s.part)*circumference}" stroke-dashoffset="${-s.start*circumference}" transform="rotate(-90 80 80)"><title>${esc(`${s.label}: ${s.value} ${tile.unit}`)}</title></circle>`).join('')}${svgText(80,79,fmt(m.total),'middle','ex-chart-total')}${svgText(80,96,short(tile.unit,15))}</svg>${legend(m.segments.map(s=>({...s,label:`${s.label}: ${fmt(s.part*100)}% (${s.value})` })))}</div>`;
    }else if(m.kind==='heatmap'){
      const n=tile.labels.length;
      let body=tile.labels.map((l,c)=>svgText(116+(c+.5)*(m.width-128)/n,24,short(l,5))).join('');
      body+=tile.series.map((s,r)=>svgText(108,60+r*42,short(s.label,12),'end')).join('');
      body+=m.cells.map(c=>`<g><rect class="ex-chart-heat-${c.level}" x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="3"/><title>${esc(`${tile.series[c.r].label} / ${tile.labels[c.c]}: ${c.value} ${tile.unit}`)}</title>${svgText(c.x+c.w/2,c.y+c.h/2+4,String(Number(c.value.toPrecision(3))),'middle','ex-chart-heat-label')}</g>`).join('');
      content=svg(m,body,tile.title)+`<div class="ex-chart-range"><span>${esc(fmt(m.min))}</span><span>Linear color scale · ${esc(tile.unit)}</span><span>${esc(fmt(m.max))}</span></div>`;
    }else{
      const p=m.plot;
      let body=phaseBackground(m)+m.ticks.map(t=>`<path class="ex-chart-gridline" d="M${p.x} ${t.y}H${p.x+p.w}"/>${svgText(p.x-8,t.y+4,axisFmt(t.value),'end')}`).join('');
      body+=`<path class="ex-chart-axis" d="M${p.x} ${p.y}V${p.y+p.h}H${p.x+p.w}"/>`;
      if(m.zero!==null)body+=`<path class="ex-chart-zero" d="M${p.x} ${m.zero}H${p.x+p.w}"/>`;
      for(const s of m.marks){
        if(m.kind==='line'){
          body+=`<polyline class="ex-chart-line ${cls(s.tone)}" points="${s.marks.map(v=>`${v.x},${v.y}`).join(' ')}"/>`;
          body+=s.marks.map(v=>`<circle class="ex-chart-fill ${cls(s.tone)}" cx="${v.x}" cy="${v.y}" r="3.5"><title>${esc(`${s.label} / ${v.label}: ${v.value}`)}</title></circle>`).join('');
        }else body+=s.marks.map(v=>`<rect class="ex-chart-fill ${cls(s.tone)}" x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}"><title>${esc(`${s.label} / ${v.label}: ${v.value}`)}</title></rect>`).join('');
      }
      body+=m.thresholds.map(t=>`<path class="ex-chart-threshold ${cls(t.tone)}" d="M${p.x} ${t.y}H${p.x+p.w}"><title>${esc(`${t.label}: ${t.value}`)}</title></path>`).join('');
      body+=m.xTicks.map((t,i)=>{
        let label=short(typeof t.label==='number'?axisFmt(t.label):t.label,10);
        if(m.annotations && Array.from(label).length*16>80){
          const chars=Array.from(label);
          while((chars.length+1)*16>80)chars.pop();
          label=chars.join('')+'…';
        }
        return svgText(t.x,p.y+p.h+17,label,t.x===p.x?'start':t.x===p.x+p.w?'end':'middle');
      }).join('');
      // Label sparse, non-negative bars directly; the full dataset stays in the table.
      if(m.kind==='bar'&&m.marks.length===1&&m.marks[0].marks.length<=6&&m.marks[0].marks.every(v=>v.value>=0&&axisFmt(v.value).length*10<=m.plot.w/m.marks[0].marks.length-8)&&!m.thresholds.length){
        body+=m.marks[0].marks.map(v=>svgText(v.x+v.w/2,v.y-5,axisFmt(v.value),'middle','ex-chart-value')).join('');
      }
      const axis=m.kind==='histogram'?`Count density (count / ${tile.unit||'unit'})`:tile.unit;
      if(m.annotations)body+=annotationMarks(m);
      else body+=svgText(p.x,15,short(axis,48),'start');
      if(m.kind==='histogram')body+=svgText(p.x+p.w,p.y+p.h+35,tile.unit,'end');
      const entries=annotationEntries(tile,m);
      const description=m.annotations?[tile.y_axis||tile.unit,tile.x_axis,...entries.map(e=>`${e.code}: ${e.label}; ${e.anchor}${e.detail?'; '+e.detail:''}`)].filter(Boolean).join('; '):'';
      content=svg(m,body,tile.title,description)+legend([...tile.series,...m.thresholds.map(t=>({...t,label:`${t.label}: ${t.value} ${tile.unit}`}))])+annotationLegend(entries);
    }
    if(tile.type==='chart')content+=dataTable(tile);
    return content+`<p class="ex-chart-provenance">${esc({illustrative:'Illustrative data',observed:'Observed data',derived:'Derived data'}[tile.data_kind])}${tile.source?' · '+esc(tile.source):''}</p>`+caption(tile);
  }
  function caption(tile){return tile.caption?`<p class="ex-chart-caption">${esc(tile.caption)}</p>`:'';}
  return Object.freeze({kinds:Object.freeze([...kinds]),layout,render});
})();
