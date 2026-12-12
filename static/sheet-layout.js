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

  function observe(root, {planner=pack}={}) {
    if (typeof planner!=='function') throw new TypeError('Expected a sheet planner');
    if (!root?.isConnected || !root.matches('.ex-grid') || mounts.has(root)) {
      throw new TypeError('A mounted, unmanaged visual grid is required');
    }
    const children=Array.from(root.children);
    if (children.length>24 || children.some(tile=>!tile.matches('.ex-tile'))) {
      throw new TypeError('Expected direct visual tile children');
    }
    const view=root.ownerDocument.defaultView;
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
      for (const [i,tile] of children.entries()) {
        tile.classList.add('ex-sheet-tile');
        tile.style.setProperty('--ex-sheet-width',`${Math.floor(widths[spans[i]-1])}px`);
        NEONTileLayout.optimize(tile);
      }
      return {columns:tracks.length,gap:Math.ceil(rowGap),spans,
        columnWidth:Math.min(...tracks),columnGap:gap};
    }

    function run() {
      frame=null;
      if (stopped || !root.isConnected) return;
      if (children.some(tile=>tile.parentElement!==root) || root.children.length!==children.length) {
        stop(); return;
      }
      const width=size();
      if (!width || !root.getClientRects().length || view.matchMedia('print').matches) { dirty=true; return; }
      if (dirty || width!==lastWidth) {
        lastWidth=width; dirty=false; grid=prepare(); signature='';
      }
      if (!grid || !children.length) return;
      const heights=children.map(tile=>Math.ceil(tile.getBoundingClientRect().height));
      if (heights.some(h=>h<=0)) { dirty=true; return; }
      const key=heights.join(',');
      if (key===signature) return;
      const items=heights.map((height,i)=>({height,span:grid.spans[i],
        kind:Array.from(children[i].classList).find(name=>name.startsWith('ex-type-'))?.slice(8)}));
      const plan=planner(items,grid.columns,grid.gap,{columnWidth:grid.columnWidth,columnGap:grid.columnGap});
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
    const observer=new view.ResizeObserver(schedule);
    function stop() {
      if (stopped) return;
      stopped=true; observer.disconnect(); view.removeEventListener('resize',refresh);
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
    view.addEventListener('resize',refresh);
    root.ownerDocument.fonts?.addEventListener('loadingdone',refresh);
    root.ownerDocument.fonts?.ready.then(()=>{if (!stopped) refresh();});
    root.addEventListener('toggle',schedule,true);
    try { run(); } catch(error) { stop(); throw error; }
    return stop;
  }
  return Object.freeze({pack,observe});
})();
