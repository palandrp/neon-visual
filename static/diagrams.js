"use strict";
// Diagram rendering port: validated tile + trusted icon provider -> markup.
const NEONDiagrams = (() => {
const tones=new Set(['cyan','pink','blue','amber','neutral','green','red']);
const exTone=value=>tones.has(value)?value:'neutral';
const exEsc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const exAttr=exEsc;
function graphHTML(tile, exIcon) {
  const nodes = new Map(tile.nodes.map(n=>[n.id,n]));
  const marker = 'arrow-'+tile.id;
  const edgeKeys = new Set(tile.edges.map(e=>`${e.from}:${e.to}`));
  const center = n => [n.x+n.w/2,n.y+n.h/2];
  function boundary(n,other) {
    const [x,y]=center(n),[ox,oy]=center(other),dx=ox-x,dy=oy-y;
    const k=Math.min((n.w/2)/Math.abs(dx||0.000001),(n.h/2)/Math.abs(dy||0.000001));
    return [x+dx*k,y+dy*k];
  }
  const edges=tile.edges.map(e=>{
    const from=nodes.get(e.from),to=nodes.get(e.to);if(!from||!to)return '';
    const [x1,y1]=boundary(from,to),[x2,y2]=boundary(to,from);
    const reverse = edgeKeys.has(`${e.to}:${e.from}`);
    const dx=x2-x1,dy=y2-y1,length=Math.hypot(dx,dy)||1;
    const cx=(x1+x2)/2-dy/length*16,cy=(y1+y2)/2+dx/length*16;
    const path=reverse?`M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`:`M${x1} ${y1} L${x2} ${y2}`;
    return `<path d="${path}" class="ex-edge" marker-end="url(#${exAttr(marker)})"/>`;
  }).join('');
  const shapes=tile.nodes.map(n=>{
    // Keep the authored rectangle and edge anchors. A tall node has room
    // for a centered icon above its text, with the whole group centered.
    const lineStep=15, cx=n.x+n.w/2, cy=n.y+n.h/2;
    const stack=n.h>=n.lines.length*lineStep+42;
    const blockHeight=22+6+n.lines.length*lineStep;
    const icon=n.icon ? exIcon(n.icon,stack
      ? {x:cx-11,y:cy-blockHeight/2,size:22}
      : {x:n.x+5,y:cy-9,size:18}) : '';
    const layout=icon ? (stack?' ex-node-stack':' ex-node-row') : '';
    const textX=icon&&!stack ? n.x+27 : cx;
    const textY=cy+(icon&&stack?14:0);
    const labels=n.lines.map((line,i)=>{
      const y=textY+(i-(n.lines.length-1)/2)*lineStep+4;
      return `<text x="${textX}" y="${y}" class="${i===0?'ex-node-title':'ex-node-sub'}">${exEsc(line)}</text>`;
    }).join('');
    return `<g class="ex-tone-${exTone(n.tone)}${layout}"><rect class="ex-node" x="${Number(n.x)}" y="${Number(n.y)}" width="${Number(n.w)}" height="${Number(n.h)}" rx="7"/>${icon}${labels}</g>`;
  }).join('');
  const description=tile.edges.map(e=>`${nodes.get(e.from).lines.join(' ')} → ${nodes.get(e.to).lines.join(' ')}`).join('; ');
  return `<div class="ex-graph-scroll" tabindex="0" role="region" aria-label="${exAttr(tile.title)}"><svg class="ex-graph" viewBox="0 0 600 220" role="img" aria-label="${exAttr(tile.title)}"><desc>${exEsc(description)}</desc><defs><marker id="${exAttr(marker)}" markerWidth="6" markerHeight="6" refX="6" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0 0 L6 3 L0 6 Z" class="ex-arrow"/></marker></defs>${edges}${shapes}</svg></div>${tile.caption?`<p class="ex-caption">${exEsc(tile.caption)}</p>`:''}`;
}
// Layout produces rectangles and directed paths, independent of artwork and theme.
const point=(x,y)=>({x,y});
const box=(node,x,y,w=172,h=70)=>({...node,x,y,w,h});
const center=n=>point(n.x+n.w/2,n.y+n.h/2);
function boundary(n,p){
  const c=center(n),dx=p.x-c.x,dy=p.y-c.y;
  const k=Math.min(n.w/2/(Math.abs(dx)||1e-9),n.h/2/(Math.abs(dy)||1e-9));
  return point(c.x+dx*k,c.y+dy*k);
}
function route(a,b,via=[]){
  const inside=(p,n)=>p.x>=n.x&&p.x<=n.x+n.w&&p.y>=n.y&&p.y<=n.y+n.h;
  let first=0,last=via.length;
  while(first<last&&inside(via[first],a))first++;
  while(last>first&&inside(via[last-1],b))last--;
  via=via.slice(first,last);
  const pts=[boundary(a,via[0]||center(b)),...via,boundary(b,via.at(-1)||center(a))];
  return pts.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
}
const edge=(a,b,via)=>({from:a.id,to:b.id,path:route(a,b,via)});
const ellipse=(cx,cy,rx,ry,t)=>point(cx+rx*Math.cos(t),cy+ry*Math.sin(t));
function arcPoints(cx,cy,rx,ry,a,b){
  return Array.from({length:11},(_,i)=>ellipse(cx,cy,rx,ry,a+(b-a)*(i+1)/12));
}
function circular(tile){
  const width=860,height=340,cx=430,cy=170,rx=300,ry=110,step=2*Math.PI/tile.nodes.length;
  const angles=tile.nodes.map((_,i)=>-Math.PI/2+i*step);
  const nodes=tile.nodes.map((n,i)=>{const p=ellipse(cx,cy,rx,ry,angles[i]);return box(n,p.x-86,p.y-35);});
  const edges=nodes.map((n,i)=>edge(n,nodes[(i+1)%nodes.length],arcPoints(cx,cy,rx,ry,angles[i],angles[i]+step)));
  return {width,height,nodes,edges,centers:[{x:cx,y:cy,label:tile.center}],tracks:[{cx,cy,rx,ry}]};
}
function loop(tile){
  const width=1000,height=334,cy=167,rx=160,ry=126;
  const groups=[tile.nodes.slice(0,tile.split),tile.nodes.slice(tile.split)];
  const nodes=[],edges=[],tracks=[],centers=[];
  for(let i=0;i<2;i++){
    const cx=i?740:260,start=i?-140:-40,end=i?140:-320;
    const angles=groups[i].map((_,j)=>(start+(end-start)*j/(groups[i].length-1))*Math.PI/180);
    const group=groups[i].map((n,j)=>{const p=ellipse(cx,cy,rx,ry,angles[j]);return box(n,p.x-86,p.y-35);});
    group.slice(0,-1).forEach((n,j)=>edges.push(edge(n,group[j+1],arcPoints(cx,cy,rx,ry,angles[j],angles[j+1]))));
    centers.push({x:cx,y:cy,label:tile.labels[i]});nodes.push(...group);
  }
  edges.push(edge(nodes[tile.split-1],nodes[tile.split]),edge(nodes.at(-1),nodes[0]));
  return {width,height,nodes,edges,centers,tracks};
}
function hierarchy(tile){
  const children=new Map(tile.nodes.map(n=>[n.id,[]])),data=new Map(tile.nodes.map(n=>[n.id,n])),childIds=new Set();
  tile.edges.forEach(e=>{children.get(e.from).push(e.to);childIds.add(e.to);});
  const root=tile.nodes.find(n=>!childIds.has(n.id)).id;
  let leaves=0,depth=0;const nodes=[];
  function visit(id,level){
    depth=Math.max(depth,level);const start=leaves;
    if(children.get(id).length)children.get(id).forEach(c=>visit(c,level+1));else leaves++;
    const x=22+(start+leaves-1)/2*196;nodes.push(box(data.get(id),x,22+level*124));
  }
  visit(root,0);const byId=new Map(nodes.map(n=>[n.id,n]));
  const edges=tile.edges.map(e=>{const a=byId.get(e.from),b=byId.get(e.to),y=a.y+a.h+27;return edge(a,b,[point(center(a).x,y),point(center(b).x,y)]);});
  return {width:44+172+(leaves-1)*196,height:44+70+depth*124,nodes,edges,centers:[],tracks:[]};
}
function architecture(tile){
  const count=Math.max(...tile.nodes.map(n=>n.layer))+1;
  const groups=Array.from({length:count},(_,i)=>tile.nodes.filter(n=>n.layer===i));
  const rows=Math.max(...groups.map(g=>g.length)),w=184,h=104,dx=260,dy=124,top=48;
  const width=2*48+w+(count-1)*dx,height=top+rows*dy-dy+h+26;
  const nodes=groups.flatMap((g,i)=>g.map((n,j)=>box(n,48+i*dx,top+(rows-g.length)*dy/2+j*dy,w,h)));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const edges=tile.edges.map((e,i)=>{
    const a=byId.get(e.from),b=byId.get(e.to),ac=center(a),bc=center(b);
    if(a.layer===b.layer){const x=a.x+w+18+i%3*7;return edge(a,b,[point(x,ac.y),point(x,bc.y)]);}
    const dir=Math.sign(b.layer-a.layer),ax=ac.x+dir*(w/2+18+i%3*7),bx=bc.x-dir*(w/2+18+i%3*7);
    if(Math.abs(a.layer-b.layer)===1){const x=(ax+bx)/2;return edge(a,b,[point(x,ac.y+(dir>0?-5:5)),point(x,bc.y+(dir>0?-5:5))]);}
    const y=dir>0?12+i%5*7:height-12-i%3*7;
    return edge(a,b,[point(ax,ac.y),point(ax,y),point(bx,y),point(bx,bc.y)]);
  });
  return {width,height,nodes,edges,centers:[],tracks:[]};
}
// Sequence geometry uses native-size text and grows vertically, not glyph compression.
// Conservative advances cover Latin/Cyrillic monospace and wider fallback glyphs.
function sequenceLines(value, width) {
  const lines=[];
  let line='',used=0;
  const advance=c=>/^[\x20-\x7e\u0400-\u052f]$/u.test(c)?8:16;
  for(const word of String(value??'').trim().split(/\s+/u).filter(Boolean)){
    const size=[...word].reduce((n,c)=>n+advance(c),0);
    if(line && used+8+size>width){lines.push(line);line='';used=0;}
    if(line){line+=' ';used+=8;}
    for(const c of word){
      const step=advance(c);
      if(line && used+step>width){lines.push(line);line='';used=0;}
      line+=c;used+=step;
    }
  }
  if(line)lines.push(line);
  return lines;
}
function sequence(tile){
  const pitch=224, cardWidth=200, margin=112, lineHeight=16;
  const width=2*margin+(tile.participants.length-1)*pitch;
  const blocks=(label,detail,w)=>({labels:sequenceLines(label,w),details:sequenceLines(detail,w)});
  const textHeight=b=>(b.labels.length+b.details.length)*lineHeight;
  const participants=tile.participants.map((p,i)=>({
    ...p,x:margin+i*pitch,y:6,w:cardWidth,
    ...blocks(p.label,p.detail,cardWidth-24)
  }));
  // Keep all lifelines aligned below the tallest participant header.
  const headerHeight=Math.max(...participants.map(p=>textHeight(p)+(p.icon?30:0)+18));
  participants.forEach(p=>{p.h=headerHeight;});
  const byId=new Map(participants.map(p=>[p.id,p]));
  let cursor=headerHeight+14;
  const messages=tile.messages.map((m,i)=>{
    const fromX=byId.get(m.from).x;
    const toX=m.kind==='message'?byId.get(m.to).x:fromX;
    const local=m.kind==='action',lost=m.outcome==='lost';
    const numbered=(tile.numbering==='none'?'':`${i+1}. `)+m.label;
    const label=local?`${byId.get(m.from).label} · ${numbered}`:numbered;
    const detail=[m.channel,m.detail].filter(Boolean).join(' · ');
    // Long annotations may extend outside the arrow interval, but its endpoints
    // always remain on the two original lifelines. Anchor actions explicitly.
    const natural=8*Math.max([...label].length,[...detail].length)+24;
    const w=Math.min(width-24,Math.max(local?cardWidth:Math.abs(toX-fromX)-24,Math.min(420,natural)));
    const content=blocks(label,detail,w-20);
    const h=textHeight(content)+(local?16:20);
    const x=Math.max(w/2+12,Math.min(width-w/2-12,(fromX+toX)/2));
    const result={...m,...content,x,y:cursor,w,h,fromX,toX,
      lineY:cursor+h-5,endX:lost?fromX+(toX-fromX)*.72:toX};
    cursor+=h+6;
    return result;
  });
  const lifelineEnd=cursor;
  const status=tile.status?{...tile.status,x:width/2,y:cursor+4,w:width-24,
    ...blocks(tile.status.label,tile.status.detail,width-48)}:null;
  if(status){status.h=textHeight(status)+16;cursor=status.y+status.h;}
  return {width,height:cursor+8,participants,messages,lifelineEnd,status};
}
function sequenceHTML(tile,renderIcon){
  const model=sequence(tile);
  const line=(text,x,y,cls)=>`<text x="${x}" y="${y}" class="${cls}">${exEsc(text)}</text>`;
  const text=(b,x,y)=>b.labels.map((s,i)=>line(s,x,y+i*16,'ex-sequence-label')).join('')+
    b.details.map((s,i)=>line(s,x,y+(b.labels.length+i)*16,'ex-sequence-detail')).join('');
  const group=(tone,body,cls)=>`<g class="${cls} ex-tone-${exTone(tone)}">${body}</g>`;
  const rect=(b,cls)=>`<rect class="${cls}" x="${b.x-b.w/2}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6"/>`;
  const lifelines=model.participants.map(p=>`<line class="ex-sequence-lifeline" x1="${p.x}" x2="${p.x}" y1="${p.y+p.h}" y2="${model.lifelineEnd}"/>`).join('');
  const participants=model.participants.map(p=>group(p.tone,rect(p,'ex-sequence-card')+
    (p.icon?renderIcon(p.icon,{x:p.x-10,y:p.y+7,size:20}):'')+
    text(p,p.x,p.y+(p.icon?44:16)),'ex-sequence-participant')).join('');
  const events=model.messages.map(m=>{
    if(m.kind==='action')return group(m.tone,rect(m,'ex-sequence-card')+
      text(m,m.x,m.y+15)+`<circle class="ex-sequence-action-anchor" cx="${m.fromX}" cy="${m.y+m.h}" r="3"/>`,'ex-sequence-action');
    const lost=m.outcome==='lost',dir=Math.sign(m.toX-m.fromX),x=m.endX,y=m.lineY;
    // Paint a small background behind the wrapped label so intermediate lifelines
    // remain readable without intersecting the message text.
    const backdrop=`<rect class="ex-sequence-label-bg" x="${m.x-m.w/2}" y="${m.y}" width="${m.w}" height="${m.h-8}" rx="3"/>`;
    const cls=m.channel==='front-channel'?' ex-sequence-front':'';
    const arrow=`<path class="ex-sequence-arrow${cls}" d="M${m.fromX} ${y}H${x}"/>`;
    const end=lost?`<path class="ex-sequence-loss" d="M${x-5} ${y-5}l10 10m0 -10l-10 10"/>`:
      `<path class="ex-sequence-arrowhead" d="M${x} ${y}l${-dir*9} -4v8Z"/>`;
    return group(lost?'red':m.tone,backdrop+text(m,m.x,m.y+14)+arrow+end,'ex-sequence-message'+(lost?' ex-sequence-lost':''));
  }).join('');
  const status=model.status?group(model.status.tone,rect(model.status,'ex-sequence-card')+
    text(model.status,model.status.x,model.status.y+15),'ex-sequence-status'):'';
  const byId=new Map(tile.participants.map(p=>[p.id,p.label]));
  const description=[...tile.participants.map(p=>[p.label,p.detail].filter(Boolean).join(': ')),
    ...tile.messages.map((m,i)=>`${tile.numbering==='none'?'':`${i+1}. `}${byId.get(m.from)}${m.kind==='message'?` → ${byId.get(m.to)}`:' (local action)'}: ${m.label}${m.channel?` [${m.channel}]`:''}${m.outcome==='lost'?' [lost]':''}${m.detail?`: ${m.detail}`:''}`),
    ...(tile.status?[[tile.status.label,tile.status.detail].filter(Boolean).join(': ')]:[]),tile.caption].filter(Boolean).join('; ');
  return `<div class="ex-diagram-scroll ex-sequence-scroll" tabindex="0" role="region" aria-label="${exAttr(tile.title)}"><svg class="ex-sequence-svg" width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}" role="img" aria-label="${exAttr(tile.title)}"><desc>${exEsc(description)}</desc>${lifelines}${participants}${events}${status}</svg></div>${tile.caption?`<p class="ex-caption">${exEsc(tile.caption)}</p>`:''}`;
}
// Fixed fields share one bit pitch. The variable tail is not drawn to byte scale.
function packetHeader(tile){
  const margin=8, pitch=Math.max(18,Math.ceil(320/tile.row_bits)), rowHeight=40, top=26;
  const contentWidth=tile.row_bits*pitch, width=contentWidth+2*margin;
  let key=0;
  const rows=tile.rows.map((row,index)=>{
    let bit=0;
    return row.map(field=>{
      const item={...field,key:++key,row:index+1,startBit:bit,endBit:bit+field.bits-1,
                  x:margin+bit*pitch,y:top+index*rowHeight,w:field.bits*pitch,h:rowHeight};
      bit+=field.bits;
      return item;
    });
  });
  const fixedBytes=tile.row_bits*rows.length/8;
  const tail=tile.tail?{...tile.tail,key:++key,x:margin,y:top+rows.length*rowHeight+6,w:contentWidth,h:40}:null;
  const minBytes=fixedBytes+(tail?.min_bytes??0),maxBytes=fixedBytes+(tail?.max_bytes??0);
  const ticks=Array.from({length:tile.row_bits},(_,bit)=>bit).filter(bit=>bit%8===0||bit===tile.row_bits-1)
    .map(bit=>({bit,x:margin+(bit+.5)*pitch}));
  const height=tail?tail.y+tail.h+margin:top+rows.length*rowHeight+margin;
  return {width,height,pitch,rows,tail,ticks,fixedBytes,minBytes,maxBytes};
}
function packetHTML(tile){
  const model=packetHeader(tile);
  // Conservative monospace advance; unfit text is kept in the visible legend.
  const fits=(value,available)=>[...value].reduce((n,c)=>n+(/^[\x20-\x7e\u0400-\u052f]$/u.test(c)?8:16),0)<=available;
  const text=(value,x,y,cls)=>`<text class="${cls}" x="${x}" y="${y}">${exEsc(value)}</text>`;
  const ruler=model.ticks.map(t=>text(t.bit,t.x,14,'ex-packet-tick')+`<path class="ex-packet-tick-mark" d="M${t.x} 18v6"/>`).join('');
  const fields=model.rows.flat();
  const cells=fields.map(f=>{
    const full=`${f.key}. ${f.label}`, short=f.short_label?`${f.key}. ${f.short_label}`:'';
    const label=fits(full,f.w-6)?full:short&&fits(short,f.w-6)?short:String(f.key);
    const size=`${f.bits} b`, showSize=fits(size,f.w-6), cx=f.x+f.w/2;
    return `<g class="ex-packet-field ex-tone-${exTone(f.tone)}"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/>${text(label,cx,f.y+(showSize?16:24),'ex-packet-label')}${showSize?text(size,cx,f.y+31,'ex-packet-size'):''}</g>`;
  }).join('');
  const tail=model.tail;
  const range=tail?`${tail.min_bytes}–${tail.max_bytes} B (Δ ${tail.step_bytes} B)`:'';
  const tailLabel=tail?`${tail.key}. ${tail.label}`:'';
  const variable=tail?`<g class="ex-packet-tail ex-tone-${exTone(tail.tone)}"><rect x="${tail.x}" y="${tail.y}" width="${tail.w}" height="${tail.h}" rx="3"/>${text(fits(tailLabel,tail.w-8)?tailLabel:String(tail.key),tail.x+tail.w/2,tail.y+16,'ex-packet-label')}${text(range,tail.x+tail.w/2,tail.y+32,'ex-packet-size')}</g>`:'';
  const summary=tail?`${model.fixedBytes} B + ${tail.min_bytes}–${tail.max_bytes} B = ${model.minBytes}–${model.maxBytes} B`:`${model.fixedBytes} B`;
  const bitRange=f=>`R${f.row} · ${f.startBit===f.endBit?f.startBit:`${f.startBit}–${f.endBit}`} · ${f.bits} b`;
  const legend=(f,location)=>`<li class="ex-tone-${exTone(f.tone)}"><strong>${f.key}. ${exEsc(f.label)}</strong><span class="ex-packet-offset">${exEsc(location)}</span>${f.detail?`<span class="ex-packet-detail">${exEsc(f.detail)}</span>`:''}</li>`;
  const description=[summary,...fields.map(f=>`${f.key}. ${f.label} (${bitRange(f)})${f.detail?`: ${f.detail}`:''}`),...(tail?[`${tail.key}. ${tail.label} (${range})${tail.detail?`: ${tail.detail}`:''}`]:[]),tile.caption].filter(Boolean).join('; ');
  return `<div class="ex-packet-summary">${exEsc(summary)}</div><div class="ex-diagram-scroll ex-packet-scroll" tabindex="0" role="region" aria-label="${exAttr(tile.title)}"><svg class="ex-packet-svg" width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}" role="img" aria-label="${exAttr(tile.title)}"><desc>${exEsc(description)}</desc>${ruler}${cells}${variable}</svg></div><ol class="ex-packet-legend">${fields.map(f=>legend(f,bitRange(f))).join('')}${tail?legend(tail,range):''}</ol>${tile.caption?`<p class="ex-caption">${exEsc(tile.caption)}</p>`:''}`;
}
function segmentedRange(tile){
  const extra=tile.interval==='inclusive'?1:0;
  const start=tile.domain.start, stop=tile.domain.end+extra;
  const before=['before','both'].includes(tile.continuation);
  const after=['after','both'].includes(tile.continuation);
  const plotWidth=Math.min(1200,Math.max(360,tile.segments.length*112));
  const left=8+(before?24:0), right=8+(after?24:0);
  const scale=plotWidth/(stop-start), y=8, h=40;
  const segments=tile.segments.map((s,i)=>({...s,key:i+1,
    x:left+(s.start-start)*scale,y,w:(s.end+extra-s.start)*scale,h}));
  const gaps=[];
  let cursor=start;
  for(const s of tile.segments){
    if(s.start>cursor)gaps.push({start:cursor,end:s.start-extra,x:left+(cursor-start)*scale,w:(s.start-cursor)*scale,y,h});
    cursor=s.end+extra;
  }
  if(cursor<stop)gaps.push({start:cursor,end:stop-extra,x:left+(cursor-start)*scale,w:(stop-cursor)*scale,y,h});
  return {width:left+plotWidth+right,height:y+h+8,left,plotWidth,scale,y,h,segments,gaps,before,after};
}
function segmentedRangeHTML(tile){
  const model=segmentedRange(tile);
  const range=(s)=>tile.interval==='inclusive'?`${s.start}–${s.end}`:`[${s.start}, ${s.end})`;
  const withUnit=s=>range(s)+(tile.unit?` ${tile.unit}`:'');
  const summary=`${withUnit(tile.domain)} · ${tile.interval}`;
  const text=(value,x,y,cls)=>`<text class="${cls}" x="${x}" y="${y}">${exEsc(value)}</text>`;
  // Keep the exact geometric scale even when a segment is too narrow for text.
  const fits=(s,w)=>[...s].length*8<=w-6;
  const rect=(s,cls)=>`<rect class="${cls}" x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"/>`;
  const track=rect({x:model.left,y:model.y,w:model.plotWidth,h:model.h},'ex-range-track');
  const gaps=model.gaps.map(g=>rect(g,'ex-range-gap')).join('');
  const segments=model.segments.map(s=>{
    const full=`${s.key}. ${range(s)}`, key=String(s.key);
    const label=fits(full,s.w)?full:fits(key,s.w)?key:'';
    const size=s.w>=2?'ex-range-cell ex-range-boundary':'ex-range-cell';
    return `<g class="ex-range-segment ex-tone-${exTone(s.tone)}">${rect(s,size)}${label?text(label,s.x+s.w/2,s.y+25,'ex-range-label'):''}</g>`;
  }).join('');
  const markers=(model.before?text('…',model.left-12,model.y+25,'ex-range-continuation'):'')+
    (model.after?text('…',model.left+model.plotWidth+12,model.y+25,'ex-range-continuation'):'');
  const legend=model.segments.map(s=>`<li class="ex-tone-${exTone(s.tone)}"><strong>${s.key}. ${exEsc(s.label)}</strong><span class="ex-range-offset">${exEsc(withUnit(s))}</span>${s.detail?`<span class="ex-range-detail">${exEsc(s.detail)}</span>`:''}</li>`).join('');
  const gapText=model.gaps.length?`Unassigned: ${model.gaps.map(withUnit).join('; ')}`:'';
  const description=[summary,model.before?'Continues before displayed domain':'',
    ...model.segments.map(s=>`${s.key}. ${s.label} (${withUnit(s)})${s.detail?`: ${s.detail}`:''}`),gapText,
    model.after?'Continues after displayed domain':'',tile.caption].filter(Boolean).join('; ');
  return `<div class="ex-range-summary">${exEsc(summary)}</div><div class="ex-diagram-scroll ex-range-scroll" tabindex="0" role="region" aria-label="${exAttr(tile.title)}"><svg class="ex-range-svg" width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}" role="img" aria-label="${exAttr(tile.title)}"><desc>${exEsc(description)}</desc>${track}${gaps}${segments}${markers}</svg></div><ol class="ex-range-legend">${legend}</ol>${gapText?`<p class="ex-range-gaps">${exEsc(gapText)}</p>`:''}${tile.caption?`<p class="ex-caption">${exEsc(tile.caption)}</p>`:''}`;
}
const layouts={cycle:circular,loop,hierarchy,architecture,sequence,'packet-header':packetHeader,'segmented-range':segmentedRange};
function layout(tile){return Object.hasOwn(layouts,tile.type)?layouts[tile.type](tile):null;}
function objectGlyph(shape,x,y){
  // Fixed viewBox, no external markup. Parameters are bounded by the DSL.
  const rect=(x,y,w,h)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`;
  let body='';
  switch(shape.kind){
    case 'service':body=rect(20,4,32,28)+'<path d="M26 12h20M26 20h20M26 26h12"/>';break;
    case 'database':body='<ellipse cx="36" cy="6" rx="17" ry="5"/><path d="M19 6v23a17 5 0 0 0 34 0V6M19 17a17 5 0 0 0 34 0"/>';break;
    case 'load-balancer':body='<circle cx="36" cy="6" r="4"/><path d="M36 10v9H12v5M36 19v5M36 19h24v5"/>'+[5,29,53].map(v=>rect(v,24,14,10)).join('');break;
    case 'cluster':case 'replicas':case 'queue':{
      const count=shape.count;
      const cols=shape.kind==='queue'?count:Math.min(3,count),rows=Math.ceil(count/cols),cw=60/cols,ch=25/rows;
      body=rect(2,2,68,34)+Array.from({length:count},(_,i)=>rect(6+i%cols*cw,6+Math.floor(i/cols)*ch,cw-3,ch-3)).join('');break;}
    case 'circuit-breaker':body='<path d="M2 20h22m24 0h22"/><circle cx="24" cy="20" r="3"/><circle cx="48" cy="20" r="3"/>'+`<path d="M27 20L45 ${shape.state==='open'?5:20}"/>`;break;
  }
  return `<g class="ex-diagram-object" transform="translate(${x} ${y})">${body}</g>`;
}
function label(line,x,y,available,cls){
  // Constrain long labels without accepting caller-supplied geometry.
  const font=cls==='ex-diagram-title'?21:cls==='ex-diagram-center'?28:17;
  const fit=[...line].length*font*.59>available?` textLength="${available}" lengthAdjust="spacingAndGlyphs"`:'';
  return `<text x="${x}" y="${y}" class="${cls}"${fit}>${exEsc(line)}</text>`;
}
function automaticHTML(tile,renderIcon){
  const model=layout(tile),marker='diagram-arrow-'+tile.id;
  const tracks=(tile.type==='loop'?model.edges.map((e,i)=>`<path class="ex-diagram-track ${i<tile.split-1?'ex-tone-blue':i<model.nodes.length-2?'ex-tone-green':'ex-tone-cyan'}" d="${e.path}"/>`).join(''):'')+model.tracks.map(t=>`<ellipse class="ex-diagram-track" cx="${t.cx}" cy="${t.cy}" rx="${t.rx}" ry="${t.ry}"/>`).join('');
  const edges=model.edges.map(e=>`<path class="ex-diagram-edge" d="${e.path}" marker-end="url(#${exAttr(marker)})"/>`).join('');
  const centers=model.centers.map(c=>{
    const rx=Math.min(100,Math.max(38,[...c.label].length*8+12));
    const hub=tile.type==='cycle'?`<ellipse class="ex-diagram-hub" cx="${c.x}" cy="${c.y}" rx="${rx}" ry="38"/>`:'';
    return hub+label(c.label,c.x,c.y+9,tile.type==='cycle'?2*rx-12:150,'ex-diagram-center');
  }).join('');
  const nodes=model.nodes.map(n=>{
    const c=center(n),object=n.object,icon=n.icon&&!object;
    const stacked=tile.type==='architecture'&&(object||icon);
    const artwork=object?`<g transform="translate(${c.x-43.2} ${n.y+4}) scale(1.2)">${objectGlyph(object,0,0)}</g>`:icon?renderIcon(n.icon,stacked?{x:c.x-18,y:n.y+6,size:36}:{x:n.x+7,y:c.y-15,size:30}):'';
    const textX=c.x+(icon&&!stacked?16:0),textY=stacked?n.y+59+(3-n.lines.length)*4:c.y-(n.lines.length-1)*10+6;
    return `<g class="ex-tone-${exTone(n.tone)}"><rect class="ex-diagram-node" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${tile.type==='cycle'||tile.type==='loop'?14:8}"/>${artwork}${n.lines.map((line,i)=>label(line,textX,textY+i*19,n.w-(icon&&!stacked?48:16),i?'ex-diagram-sub':'ex-diagram-title')).join('')}</g>`;
  }).join('');
  const byId=new Map(model.nodes.map(n=>[n.id,n]));
  const details=model.nodes.map(n=>`${n.lines.join(' ')}${n.object?` (${n.object.kind}${n.object.count?`, ${n.object.count}`:''}${n.object.state?`, ${n.object.state}`:''})`:''}`);
  const description=[...model.centers.map(c=>c.label),...details,...model.edges.map(e=>`${byId.get(e.from).lines[0]} → ${byId.get(e.to).lines[0]}`)].join('; ');
  return `<div class="ex-diagram-scroll" tabindex="0" role="region" aria-label="${exAttr(tile.title)}"><svg class="ex-diagram-svg ex-diagram-${tile.type}${model.width>1600?' ex-diagram-dense':''}" width="${Math.ceil(model.width*.85)}" height="${Math.ceil(model.height*.85)}" viewBox="0 0 ${model.width} ${model.height}" role="img" aria-label="${exAttr(tile.title)}"><desc>${exEsc(description)}</desc><defs><marker id="${exAttr(marker)}" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 Z" class="ex-diagram-arrow"/></marker></defs>${tracks}${edges}${centers}${nodes}</svg></div>${tile.caption?`<p class="ex-caption">${exEsc(tile.caption)}</p>`:''}`;
}
function render(tile,{renderIcon=()=>''}={}){
  if(tile.type==='graph')return graphHTML(tile,renderIcon);
  if(tile.type==='sequence')return sequenceHTML(tile,renderIcon);
  if(tile.type==='packet-header')return packetHTML(tile);
  if(tile.type==='segmented-range')return segmentedRangeHTML(tile);
  return Object.hasOwn(layouts,tile.type)?automaticHTML(tile,renderIcon):'';
}
return Object.freeze({kinds:Object.freeze(['graph',...Object.keys(layouts)]),layout,render});
})();
