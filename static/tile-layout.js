'use strict';
const NEONTileLayout = (() => {
  const MIN_VECTOR_FONT = 12;
  const OWN_CLASSES = ['ex-layout-active','ex-layout-side-left','ex-layout-side-right',
    'ex-layout-list','ex-layout-horizontal','ex-layout-vertical','ex-layout-graphic'];
  const OWN_PROPERTIES = ['--ex-layout-columns','--ex-layout-side','--ex-layout-vector-width'];
  const direct = (root, selector) => Array.from(root.children).filter(el => el.matches(selector));
  const tiles = root => direct(root, '.ex-tile');
  let probeId = 0;

  // Each adapter identifies contiguous renderer-owned regions, in reading order.
  const adapters = [
    ['.ex-type-packet-header','.ex-packet-scroll','.ex-packet-legend'],
    ['.ex-type-segmented-range','.ex-range-scroll','.ex-range-legend'],
    ['.ex-type-chart','.ex-chart-scroll','.ex-chart-legend,.ex-chart-annotations'],
    ['.ex-type-sequence,.ex-type-cycle,.ex-type-loop,.ex-type-hierarchy,.ex-type-architecture,.ex-type-graph',
      '.ex-diagram-scroll,.ex-graph-scroll','.ex-caption']
  ];
  function pairFor(tile) {
    const donut = direct(tile,'.ex-chart-donut')[0];
    const match = adapters.find(([type]) => tile.matches(type));
    const adapter = donut ? [donut,'svg','.ex-chart-legend'] : match && [tile,match[1],match[2]];
    if (!adapter) return null;
    const [parent,plotSelector,sideSelector] = adapter;
    const plot = direct(parent,plotSelector)[0];
    if (!plot) return null;
    const side = [];
    for (let el=plot.nextElementSibling; el?.matches(sideSelector); el=el.nextElementSibling) {
      side.push(el);
    }
    return side.length ? {plot,side} : null;
  }

  function restoreFocus(tile, active) {
    if (active && active !== tile.ownerDocument.activeElement && active.isConnected) active.focus({preventScroll:true});
  }
  function reset(tile) {
    const active=tile.contains(tile.ownerDocument.activeElement)?tile.ownerDocument.activeElement:null;
    // Preserve the actual nodes (including open details and event handlers).
    for (const pair of tile.querySelectorAll('.ex-layout-pair')) {
      const [primary,secondary] = pair.children;
      pair.before(...primary.childNodes,...secondary.childNodes);
      pair.remove();
    }
    tile.classList.remove(...OWN_CLASSES);
    for (const property of OWN_PROPERTIES) tile.style.removeProperty(property);
    restoreFocus(tile,active);
  }

  function apply(tile, candidate) {
    const {placement,columns,orientation,vectorWidth,sideFraction} = candidate;
    if (!['bottom','left','right'].includes(placement) || ![0,1,2,3].includes(columns) ||
        !['default','horizontal','vertical'].includes(orientation) ||
        !(vectorWidth === null || (Number.isFinite(vectorWidth) && vectorWidth > 0)) ||
        ![1/3,1/2].includes(sideFraction)) throw new TypeError('Invalid tile layout candidate');
    const active=tile.contains(tile.ownerDocument.activeElement)?tile.ownerDocument.activeElement:null;
    reset(tile);
    tile.classList.add('ex-layout-active');
    if (columns) {
      tile.classList.add('ex-layout-list');
      tile.style.setProperty('--ex-layout-columns',String(columns));
    }
    if (orientation !== 'default') tile.classList.add(`ex-layout-${orientation}`);
    if (vectorWidth !== null) {
      tile.classList.add('ex-layout-graphic');
      tile.style.setProperty('--ex-layout-vector-width',`${vectorWidth}px`);
    }
    if (placement !== 'bottom') {
      const parts = pairFor(tile);
      if (!parts) { reset(tile); throw new TypeError('Tile has no auxiliary region'); }
      const pair = tile.ownerDocument.createElement('div');
      const primary = tile.ownerDocument.createElement('div');
      const secondary = tile.ownerDocument.createElement('div');
      pair.className='ex-layout-pair'; primary.className='ex-layout-primary'; secondary.className='ex-layout-secondary';
      parts.plot.before(pair);
      pair.append(primary,secondary);
      primary.append(parts.plot);
      secondary.append(...parts.side);
      tile.classList.add(`ex-layout-side-${placement}`);
      tile.style.setProperty('--ex-layout-side',`${sideFraction*100}%`);
    }
    restoreFocus(tile,active);
  }

  function vectorSizes(tile) {
    // Intrinsic-width diagrams and annotated charts keep their native geometry.
    const svg = tile.querySelector('.ex-diagram-svg,.ex-graph,.ex-chart-svg:not(.ex-chart-annotated)');
    if (!svg) return [null];
    const box = svg.viewBox.baseVal;
    const fonts = Array.from(svg.querySelectorAll('text'), el => parseFloat(tile.ownerDocument.defaultView.getComputedStyle(el).fontSize));
    if (!box.width || !fonts.length || fonts.some(n => !Number.isFinite(n) || n <= 0)) return [null];
    const minimum = Math.ceil(box.width * MIN_VECTOR_FONT / Math.min(...fonts));
    const nominal = Number(svg.getAttribute('width')) || box.width;
    const natural = Math.max(minimum,nominal);
    return natural === minimum ? [natural] : [natural,minimum];
  }

  function variants(tile,width) {
    const pair = pairFor(tile);
    // Measure side layouts at two column ratios.
    const placements = [{placement:'bottom',sideFraction:1/3}];
    if (pair && width >= 350) {
      for (const sideFraction of [1/3,1/2]) for (const placement of ['right','left']) {
        placements.push({placement,sideFraction});
      }
    }
    const columns = tile.matches('.ex-type-list') ? [1,2,3].filter(n => n===1 || width/n>=200) : [0];
    const orientations = tile.matches('.ex-type-flow,.ex-type-levels') ? ['horizontal','vertical'] : ['default'];
    const sizes=vectorSizes(tile), result=[];
    for (const pos of placements) for (const vectorWidth of sizes) {
      for (const count of columns) for (const orientation of orientations) {
        result.push({...pos,vectorWidth,columns:count,orientation});
      }
    }
    return result;
  }

  function namespaceIds(tile) {
    const prefix=`ex-layout-probe-${++probeId}-`;
    const ids=new Map();
    for (const el of [tile,...tile.querySelectorAll('[id]')]) {
      if (!el.id) continue;
      ids.set(el.id,prefix+el.id); el.id=ids.get(el.id);
    }
    for (const el of [tile,...tile.querySelectorAll('*')]) {
      for (const attr of Array.from(el.attributes)) {
        let value=attr.value;
        if (['aria-labelledby','aria-describedby'].includes(attr.name)) {
          value=value.split(/\s+/).map(id=>ids.get(id)||id).join(' ');
        } else if (['href','xlink:href'].includes(attr.name) && value.startsWith('#')) {
          value=ids.has(value.slice(1))?'#'+ids.get(value.slice(1)):value;
        } else if (value.includes('url(#')) {
          value=value.replace(/url\(#([^)]*)\)/g,(match,id)=>ids.has(id)?`url(#${ids.get(id)})`:match);
        }
        if (value!==attr.value) attr.value=value;
      }
    }
  }

  // Count only spare width shared by a whole column, not the short last
  // line of a paragraph or a single short cell. Keep a normal reading gutter.
  function tableSlack(tile) {
    if (!tile.matches('.ex-type-table')) return 0;
    const table=tile.querySelector('.ex-table');
    if (!table || !table.rows.length) return 0;
    const rows=Array.from(table.rows), count=rows[0].cells.length;
    if (!count || rows.some(row=>row.cells.length!==count ||
        Array.from(row.cells).some(cell=>cell.colSpan!==1 || cell.rowSpan!==1))) return 0;
    const view=tile.ownerDocument.defaultView, range=tile.ownerDocument.createRange();
    let total=0;
    for(let i=0;i<count;i++) {
      let spare=Infinity, height=0;
      for(const row of rows) {
        const cell=row.cells[i], rect=cell.getBoundingClientRect(), style=view.getComputedStyle(cell);
        const width=Math.max(0,rect.width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight));
        range.selectNodeContents(cell);
        const content=range.getBoundingClientRect();
        const allowance=Math.max(2*parseFloat(style.fontSize),.15*width);
        spare=Math.min(spare,Math.max(0,width-content.width-allowance));
        height+=rect.height;
      }
      if(Number.isFinite(spare)) total+=spare*height;
    }
    return total;
  }

  // Measure unused rectangular regions, including SVG viewBox letterboxing.
  // This is not a count of painted pixels or whitespace within a diagram.
  function contentSlack(tile) {
    const primary=tile.querySelector('.ex-layout-primary');
    const secondary=tile.querySelector('.ex-layout-secondary');
    const paired=primary && secondary ? Math.max(primary.offsetHeight,secondary.offsetHeight)*
      (primary.offsetWidth+secondary.offsetWidth)-primary.offsetHeight*primary.offsetWidth-
      secondary.offsetHeight*secondary.offsetWidth : 0;
    const graphics=Array.from(tile.querySelectorAll('.ex-diagram-scroll,.ex-graph-scroll,.ex-chart-scroll'));
    const unused=graphics.reduce((sum,region)=>{
      const svg=direct(region,'svg')[0];
      if(!svg)return sum;
      const box=svg.viewBox.baseVal, matrix=svg.getScreenCTM();
      const w=Math.min(region.clientWidth,svg.clientWidth,
        box.width && matrix ? box.width*Math.hypot(matrix.a,matrix.b) : Infinity);
      const h=Math.min(region.clientHeight,svg.clientHeight,
        box.height && matrix ? box.height*Math.hypot(matrix.c,matrix.d) : Infinity);
      return sum+Math.max(0,region.clientWidth*region.clientHeight-w*h);
    },0);
    return Math.min(tile.offsetWidth*tile.offsetHeight,Math.max(0,paired)+unused+tableSlack(tile));
  }

  function geometry(tile,variant,width,contentAware) {
    const scrolls=Array.from(tile.querySelectorAll('.ex-diagram-scroll,.ex-graph-scroll,.ex-chart-scroll,.ex-table-scroll'));
    const overflowX=scrolls.reduce((total,el)=>total+Math.max(0,el.scrollWidth-el.clientWidth),0);
    const primary=tile.querySelector('.ex-layout-primary');
    const secondary=tile.querySelector('.ex-layout-secondary');
    // Bounding-box slack in paired regions, not a pixel coverage estimate.
    const pairedSlack=primary && secondary ? Math.max(primary.offsetHeight,secondary.offsetHeight)*
      (primary.offsetWidth+secondary.offsetWidth)-primary.offsetHeight*primary.offsetWidth-
      secondary.offsetHeight*secondary.offsetWidth : 0;
    const graphicSlack=scrolls.reduce((sum,region)=>{
      const svg=direct(region,'svg')[0];
      return sum+(svg?Math.max(0,region.clientWidth-svg.clientWidth)*region.clientHeight:0);
    },0);
    const slack=Math.max(0,pairedSlack)+graphicSlack;
    const flow=direct(tile,'.ex-flow,.ex-levels')[0];
    const narrowFlow=variant.orientation==='horizontal' && flow &&
      Array.from(flow.children).some(el=>el.offsetWidth<96);
    const valid=tile.scrollWidth<=tile.clientWidth+1 && !narrowFlow &&
      (!secondary || secondary.clientWidth>=160);
    return Object.freeze({...variant,width,height:tile.offsetHeight,overflowX,slack,...(contentAware?{contentSlack:contentSlack(tile)}:{}),valid:Boolean(valid)});
  }

  function measure(tile,widths,{contentAware=false}={}) {
    if (!tile?.isConnected || !tile.matches('.ex-tile') || !tile.getClientRects().length) throw new TypeError('A mounted tile is required');
    if (!Array.isArray(widths) || !widths.length || widths.length>12 ||
        widths.some(w=>!Number.isFinite(w)||w<1)) throw new TypeError('Provide 1–12 positive CSS widths');
    const host=tile.ownerDocument.createElement('div');
    host.className='ex-layout-probe'; host.setAttribute('aria-hidden','true'); host.inert=true;
    const clone=tile.cloneNode(true);
    reset(clone); namespaceIds(clone);
    host.append(clone); tile.parentElement.append(host);
    const result=[];
    try {
      for (const width of new Set(widths)) {
        clone.style.width=`${width}px`;
        const options=variants(clone,width);
        for (const variant of options) {
          apply(clone,variant);
          result.push(geometry(clone,variant,width,contentAware));
        }
        reset(clone);
      }
    } finally { host.remove(); }
    return Object.freeze(result);
  }

  function choose(candidates) {
    // Compare only variants at the same width. The sheet owns width allocation.
    if (new Set(candidates.map(c=>c.width)).size>1) throw new TypeError('Compare candidates at one width');
    return candidates.filter(c=>c.valid).reduce((best,c)=>{
      if (!best) return c;
      for (const key of ['overflowX','height','slack']) {
        if (c[key]!==best[key]) return c[key]<best[key]?c:best;
      }
      return best;
    },null);
  }

  function optimize(tile) {
    const width=tile.offsetWidth;
    if (!width) return null;
    const best=choose(measure(tile,[width]));
    if (best) apply(tile,best); else reset(tile);
    return best;
  }

  function observe(root) {
    // The host owns insertion/removal of tiles. Observe their assigned widths,
    // not heights produced by our own layout changes.
    const view=root.ownerDocument.defaultView;
    let viewportWidth=view.innerWidth;
    const children=tiles(root), widths=new Map();
    let frame=null, stopped=false, force=true;
    function run() {
      frame=null;
      if (stopped) return;
      const all=force; force=false;
      for (const tile of children) {
        if (tile.parentElement!==root) continue;
        const width=tile.offsetWidth;
        if (all || widths.get(tile)!==width) {
          widths.set(tile,width); optimize(tile);
        }
      }
    }
    function schedule() { if (!stopped && frame===null) frame=view.requestAnimationFrame(run); }
    function refresh() { force=true; schedule(); }
    function viewportResized() {
      const width=view.innerWidth, widthChanged=width!==viewportWidth;
      viewportWidth=width;
      // Narrow layouts depend on width, not browser chrome height.
      // ResizeObserver still handles actual changes to the measured content.
      if (widthChanged || width>1200) refresh();
    }
    const observer=new view.ResizeObserver(schedule);
    for (const tile of children) observer.observe(tile);
    view.addEventListener('resize',viewportResized);
    root.ownerDocument.fonts?.ready.then(refresh);
    run();
    return () => {
      stopped=true; observer.disconnect(); view.removeEventListener('resize',viewportResized);
      if (frame!==null) view.cancelAnimationFrame(frame);
      for (const tile of children) reset(tile);
    };
  }
  return Object.freeze({measure,choose,apply,reset,optimize,observe,contentSlack});
})();
