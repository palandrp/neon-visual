'use strict';
const NEONSheetLayout = (() => {
  // Coordinates use grid columns horizontally and CSS pixels vertically.
  function pack(items, columns, gap) {
    if (!Number.isInteger(columns) || columns < 1 || columns > 12 ||
        !Number.isFinite(gap) || gap < 0 || !Array.isArray(items) || items.length > 24 ||
        items.some(t => !Number.isInteger(t.span) || t.span < 1 || t.span > columns ||
          !Number.isFinite(t.height) || t.height <= 0)) throw new TypeError('Invalid sheet geometry');
    const height = placed => placed.reduce((h,p)=>Math.max(h,p.y+p.height),0);
    const rows=[];
    let x=0,y=0,bottom=0;
    for (const item of items) {
      if (x+item.span>columns) { x=0; y=bottom+gap; }
      rows.push({...item,column:x,y});
      x+=item.span; bottom=Math.max(bottom,y+item.height);
    }
    const packed=[];
    for (const item of items) {
      const previous=packed.at(-1);
      const ys=[...new Set([previous?.y??0,...packed.map(p=>p.y+p.height+gap)])].sort((a,b)=>a-b);
      let position;
      for (const top of ys) {
        if (previous && top<previous.y) continue;
        for (let col=0;col+item.span<=columns;col++) {
          if (previous && top===previous.y && col<previous.column) continue;
          const collision=packed.some(p=>col<p.column+p.span && col+item.span>p.column &&
            top<p.y+p.height+gap && top+item.height+gap>p.y);
          if (!collision) { position={...item,column:col,y:top}; break; }
        }
        if (position) break;
      }
      packed.push(position);
    }
    const placements=height(packed)<=height(rows)?packed:rows;
    return {height:height(placements),placements};
  }

  const mounts=new WeakMap();
  const tileProperties=['--ex-sheet-column','--ex-sheet-row','--ex-sheet-width'];
  function clearPositions(root, children) {
    root.classList.remove('ex-sheet-active');
    root.style.removeProperty('--ex-sheet-rows');
    for (const tile of children) {
      for (const property of tileProperties) tile.style.removeProperty(property);
      tile.classList.remove('ex-sheet-tile');
    }
  }

  function assignWidth(tile,width) {
    tile.classList.add('ex-sheet-tile');
    tile.style.setProperty('--ex-sheet-width',`${width}px`);
  }

  function measureChoices(tile,span,widths) {
    const columns=widths.length, minSpan=Math.min(2,columns);
    const density=columns>1 && (tile.matches('.ex-type-table') ||
      tile.querySelector('.ex-diagram-scroll svg,.ex-graph-scroll svg,.ex-chart-scroll svg'));
    const widthsToTry=density ? widths.map((_,i)=>i+1) :
      [span,span-1,span+1,Math.floor(span*.6),Math.ceil(span*1.6)];
    const options=[...new Set(widthsToTry
      .map(n=>Math.max(minSpan,Math.min(columns,n))).concat(span))]
      .filter(n=>n===span || widths[n-1]>=250);
    function measure(spans) {
      const measured=NEONTileLayout.measure(tile,spans.map(n=>widths[n-1]),{contentAware:columns>1});
      return spans.flatMap(n=>{
        const valid=measured.filter(c=>c.width===widths[n-1]&&c.valid);
        const local=NEONTileLayout.choose(valid);
        if(!local) return [];
        // At equal overflow, retain a density-oriented layout as well as
        // the height-oriented reference. The one-column path stays unchanged.
        const compact=columns===1?local:valid.filter(c=>c.overflowX===local.overflowX).reduce((best,c)=>
          c.height+2*c.contentSlack/c.width<best.height+2*best.contentSlack/best.width?c:best,local);
        return [...new Set([local,compact])].map(candidate=>({span:n,height:candidate.height+1,
          overflowX:candidate.overflowX,slack:columns===1?candidate.slack:candidate.contentSlack,layout:candidate}));
      });
    }
    const choices=measure(options);
    // A native graphic may require more width than the initial span search offers.
    if(!choices.some(c=>c.overflowX===0)) {
      const remaining=widths.map((_,i)=>i+1).filter(n=>!options.includes(n));
      if(remaining.length) choices.push(...measure(remaining));
    }
    const reference=choices.reduce((best,c)=>!best || Math.abs(c.span-span)<Math.abs(best.span-span)?c:best,null);
    const rank=(a,b)=>a.overflowX-b.overflowX ||
      (density ? (a.height*widths[a.span-1]+2*a.slack)-(b.height*widths[b.span-1]+2*b.slack) :
        Math.abs(a.span-span)-Math.abs(b.span-span)) || a.height-b.height;
    const ranked=choices.filter(c=>c!==reference).sort(rank);
    // Preserve distinct widths before retaining extra layouts at a width.
    // All minimum-overflow widths compete before scrolling alternatives.
    const minimum=Math.min(...choices.map(c=>c.overflowX));
    const variants=[], seen=new Set();
    for(const c of ranked.filter(c=>c.overflowX===minimum)) {
      if(seen.has(c.span))continue;
      seen.add(c.span);variants.push(c);
    }
    for(const c of ranked)if(!variants.includes(c))variants.push(c);
    variants.length=Math.min(10,variants.length);
    return {reference,variants};
  }

  function observe(root, {planner=pack,jointPlanner=null}={}) {
    if (typeof planner!=='function' || (jointPlanner!==null && typeof jointPlanner!=='function')) {
      throw new TypeError('Expected a sheet planner');
    }
    if (!root?.isConnected || !root.matches('.ex-grid') || mounts.has(root)) {
      throw new TypeError('A mounted, unmanaged visual grid is required');
    }
    const children=Array.from(root.children);
    if (children.length>24 || children.some(tile=>!tile.matches('.ex-tile'))) {
      throw new TypeError('Expected direct visual tile children');
    }
    const view=root.ownerDocument.defaultView;
    let viewportWidth=view.innerWidth;
    let frame=null, stopped=false, dirty=true, grid=null, signature='';
    const size=()=>root.clientWidth;
    let lastWidth=-1;

    function prepare() {
      clearPositions(root,children);
      for (const tile of children) NEONTileLayout.reset(tile);
      const style=view.getComputedStyle(root);
      const tracks=style.gridTemplateColumns.split(/\s+/).map(s=>/^\d+(?:\.\d+)?px$/.test(s)?parseFloat(s):NaN);
      const gap=parseFloat(style.columnGap)||0;
      const rowGap=parseFloat(style.rowGap)||0;
      // The legacy grid supplies the responsive spans. Fractional tracks may
      // differ by a subpixel; use the smallest width for each span.
      if (style.display!=='grid' || !tracks.length || tracks.length>12 ||
          tracks.some(n=>!Number.isFinite(n)||n<=0) || Math.max(...tracks)-Math.min(...tracks)>1) return null;
      const widths=Array.from({length:tracks.length},(_,i)=>{
        const span=i+1;
        return Math.min(...tracks.slice(0,tracks.length-i).map((_,start)=>
          tracks.slice(start,start+span).reduce((sum,n)=>sum+n,0)+gap*i));
      });
      const spans=children.map(tile=>{
        const width=tile.getBoundingClientRect().width;
        return widths.findIndex(w=>Math.abs(w-width)<=2)+1;
      });
      if (spans.some(span=>!span || widths[span-1]<1)) return null;
      const grid={columns:tracks.length,gap:Math.ceil(rowGap),spans,
        columnWidth:Math.min(...tracks),columnGap:gap};
      const context={columnWidth:grid.columnWidth,columnGap:grid.columnGap};
      const pixelWidths=widths.map(Math.floor);
      const items=[];
      for (const [i,tile] of children.entries()) {
        const span=spans[i], width=pixelWidths[span-1];
        if (!jointPlanner) {
          assignWidth(tile,width);
          NEONTileLayout.optimize(tile);
          continue;
        }
        const {reference,variants}=measureChoices(tile,span,pixelWidths);
        const kind=Array.from(tile.classList).find(name=>name.startsWith('ex-type-'))?.slice(8);
        const baseSpan=reference?.span??span;
        assignWidth(tile,pixelWidths[baseSpan-1]);
        if(reference)NEONTileLayout.apply(tile,reference.layout);
        spans[i]=baseSpan;
        items.push({kind,span:baseSpan,height:Math.ceil(tile.getBoundingClientRect().height),
          overflowX:reference?.overflowX??Math.max(0,tile.scrollWidth-tile.clientWidth),
          slack:reference?.slack??0,layout:reference?.layout??null,variants});
      }
      if (jointPlanner && items.length) {
        const plan=jointPlanner(items,grid.columns,grid.gap,context);
        for(const [i,p] of plan.placements.entries()) {
          const tile=children[i];
          assignWidth(tile,pixelWidths[p.span-1]);
          if(p.layout)NEONTileLayout.apply(tile,p.layout);else NEONTileLayout.reset(tile);
          grid.spans[i]=p.span;
        }
        const actual=children.map(tile=>Math.ceil(tile.getBoundingClientRect().height));
        // Keep the selected widths even if the host's styles change a measured height.
        // Repack the live rectangles rather than permitting an overlap.
        grid.plan=actual.some((height,i)=>height>plan.placements[i].height)?
          pack(actual.map((height,i)=>({height,span:grid.spans[i]})),grid.columns,grid.gap):plan;
      }
      return grid;
    }

    function run() {
      frame=null;
      if (stopped || !root.isConnected) return;
      if (children.some(tile=>tile.parentElement!==root) || root.children.length!==children.length) {
        stop(); return;
      }
      const width=size();
      if (!width || !root.getClientRects().length || view.matchMedia('print').matches) { dirty=true; return; }
      const changed=jointPlanner && grid && signature &&
        children.map(tile=>Math.ceil(tile.getBoundingClientRect().height)).join(',')!==signature;
      if (dirty || width!==lastWidth || changed) {
        lastWidth=width; dirty=false; grid=prepare(); signature='';
      }
      if (!grid || !children.length) return;
      const heights=children.map(tile=>Math.ceil(tile.getBoundingClientRect().height));
      if (heights.some(h=>h<=0)) { dirty=true; return; }
      const key=heights.join(',');
      if (key===signature) return;
      const items=heights.map((height,i)=>({height,span:grid.spans[i],
        kind:Array.from(children[i].classList).find(name=>name.startsWith('ex-type-'))?.slice(8)}));
      const plan=grid.plan || planner(items,grid.columns,grid.gap,{columnWidth:grid.columnWidth,columnGap:grid.columnGap});
      const edges=[...new Set([0,plan.height,...plan.placements.flatMap(p=>[p.y,p.y+p.height])])].sort((a,b)=>a-b);
      const lines=new Map(edges.map((edge,i)=>[edge,i+1]));
      root.style.setProperty('--ex-sheet-rows',edges.slice(1).map((edge,i)=>`${edge-edges[i]}px`).join(' '));
      for (const [i,p] of plan.placements.entries()) {
        const tile=children[i];
        tile.style.setProperty('--ex-sheet-column',`${p.column+1} / span ${p.span}`);
        tile.style.setProperty('--ex-sheet-row',`${lines.get(p.y)} / ${lines.get(p.y+p.height)}`);
      }
      root.classList.add('ex-sheet-active');
      signature=key;
    }
    function schedule() { if (!stopped && frame===null) frame=view.requestAnimationFrame(run); }
    function refresh() { dirty=true; schedule(); }
    function viewportResized() {
      const width=view.innerWidth, widthChanged=width!==viewportWidth;
      viewportWidth=width;
      // Narrow layouts depend on width, not browser chrome height.
      // ResizeObserver still handles actual changes to the measured content.
      if (widthChanged || width>1200) refresh();
    }
    const observer=new view.ResizeObserver(schedule);
    function stop() {
      if (stopped) return;
      stopped=true; observer.disconnect(); view.removeEventListener('resize',viewportResized);
      root.ownerDocument.fonts?.removeEventListener('loadingdone',refresh);
      root.removeEventListener('toggle',schedule,true);
      if (frame!==null) view.cancelAnimationFrame(frame);
      clearPositions(root,children);
      for (const tile of children) NEONTileLayout.reset(tile);
      mounts.delete(root);
    }
    mounts.set(root,stop);
    observer.observe(root);
    for (const tile of children) observer.observe(tile);
    view.addEventListener('resize',viewportResized);
    root.ownerDocument.fonts?.addEventListener('loadingdone',refresh);
    root.ownerDocument.fonts?.ready.then(()=>{if (!stopped) refresh();});
    root.addEventListener('toggle',schedule,true);
    try { run(); } catch(error) { stop(); throw error; }
    return stop;
  }
  return Object.freeze({pack,observe});
})();
