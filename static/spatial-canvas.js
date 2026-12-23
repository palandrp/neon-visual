'use strict';
const NEONSpatialCanvas = (() => {
  const mounts=new WeakMap(),plans=new WeakMap();
  const factors=[.65,.8,.9,1,1.15,1.3,1.5];
  const kind=tile=>Array.from(tile.classList).find(c=>c.startsWith('ex-type-'))?.slice(8);
  const span=tile=>Number(Array.from(tile.classList).find(c=>c.startsWith('ex-span-'))?.slice(8))||6;
  const overflow=tile=>Array.from(tile.querySelectorAll(
    '.ex-diagram-scroll,.ex-graph-scroll,.ex-chart-scroll,.ex-table-scroll,.ex-packet-scroll,.ex-range-scroll,.ex-sequence-scroll'
  )).reduce((sum,el)=>sum+Math.max(0,el.scrollWidth-el.clientWidth),0);
  const dimensions=tile=>({w:tile.offsetWidth,h:Math.ceil(tile.getBoundingClientRect().height)+1});
  const px=n=>`${n}px`;
  function selectCandidates(candidates,preferred) {
    const perWidth=new Map();
    for(const c of candidates) {
      if(!perWidth.has(c.width))perWidth.set(c.width,[]);
      perWidth.get(c.width).push(c);
    }
    const choices=Array.from(perWidth.values(),list=>NEONTileLayout.choose(list)).filter(Boolean);
    if(!choices.length)return null;
    choices.sort((a,b)=>a.overflowX-b.overflowX||
      Math.abs(a.width-preferred)-Math.abs(b.width-preferred)||a.height-b.height);
    const base=choices[0];
    const variants=choices.filter(c=>c!==base&&c.overflowX===0).slice(0,10);
    return {base,variants};
  }
  function mount(grid,{referenceWidth=1888,gap=8,targetAspect=1.6,focalIndex,allowTradeoff=true,
                        initialView=null,onRead=null,fill=false,
                        onError=error=>console.warn('Spatial layout unavailable.',error)}={}) {
    if(!grid?.isConnected||!grid.matches('.ex-grid')||mounts.has(grid)||
       grid.classList.contains('ex-sheet-active'))throw new TypeError('A mounted, unmanaged visual grid is required');
    const tiles=Array.from(grid.children);
    if(typeof fill!=='boolean'||!tiles.length||tiles.length>24||tiles.some(t=>!t.matches('.ex-tile'))||
       !Number.isInteger(referenceWidth)||referenceWidth<640||referenceWidth>3840||
       !Number.isFinite(gap)||gap<0||gap>64||typeof onError!=='function'||
       !Number.isFinite(targetAspect)||targetAspect<.5||targetAspect>3||typeof allowTradeoff!=='boolean'||
       (focalIndex!==undefined&&(!Number.isInteger(focalIndex)||focalIndex<0||focalIndex>=tiles.length))||
       (onRead!==null&&typeof onRead!=='function'))throw new TypeError('Invalid spatial canvas');
    const doc=grid.ownerDocument,view=doc.defaultView,parent=grid.parentNode;
    const element=(tag,cls)=>{const el=doc.createElement(tag);el.className=cls;return el;};
    const shell=element('div','ex-spatial-shell'),tools=element('div','ex-spatial-tools');
    const viewport=element('div','ex-spatial-viewport'),background=element('div','ex-spatial-background');
    // The camera fits the unobstructed area. Its world can pan behind overlays.
    const frameBox=fill?element('div','ex-spatial-frame'):viewport;
    if(fill)shell.classList.add('ex-spatial-fill');
    viewport.tabIndex=0;viewport.setAttribute('role','region');
    viewport.setAttribute('aria-label','Spatial explanation. Arrow keys pan, plus and minus zoom, Home fits and Enter focuses.');
    background.setAttribute('aria-hidden','true');
    const status=element('span','ex-spatial-status');
    const oldGridStyle=grid.getAttribute('style'),oldStyles=tiles.map(t=>t.getAttribute('style'));
    const oldFocal=tiles.map(t=>t.getAttribute('data-ex-spatial-focal'));
    let camera=null,plan=null,fitMode='overview',focusIndex=null,stopped=false,frame=null,drag=null;
    function restoreStyle(el,value){
      if(value===null)el.removeAttribute('style');
      else el.style.cssText=value;
    }
    function button(label,title,action) {
      const b=element('button','');b.type='button';b.textContent=label;b.title=title;
      b.setAttribute('aria-label',title);b.addEventListener('click',action);tools.append(b);
    }
    function render() {
      if(!camera||stopped)return;
      const t=NEONCamera.transform(camera);
      grid.style.transform=`translate(${t.x}px,${t.y}px) scale(${t.scale})`;
      status.textContent=`${Math.round(camera.scale*100)}%`;
    }
    function viewportSize() {
      return {width:Math.max(1,frameBox.clientWidth),height:Math.max(1,frameBox.clientHeight)};
    }
    function fitCurrent() {
      if(!plan||!camera)return;
      if(fitMode==='overview') camera=NEONCamera.fit(camera,{x:0,y:0,w:plan.width,h:plan.height},{maxScale:1});
      else if(fitMode==='tile') camera=NEONCamera.fit(camera,plan.placements[focusIndex],{maxScale:2});
      render();
    }
    function overview(){fitMode='overview';focusIndex=null;fitCurrent();}
    function getView(){
      return Object.freeze({mode:fitMode,index:focusIndex,x:camera.x,y:camera.y,scale:camera.scale});
    }
    function restoreView(saved){
      if(saved?.mode==='tile')focusTile(saved.index);
      if(saved?.mode==='free'){
        camera=NEONCamera.create({...camera,x:saved.x,y:saved.y,scale:saved.scale});
        fitMode='free';render();
      }
    }
    function readingIndex(){
      if(fitMode==='overview')return null;
      if(fitMode==='tile')return focusIndex;
      const atCenter=plan.placements.find(p=>camera.x>=p.x&&camera.x<=p.x+p.w&&
        camera.y>=p.y&&camera.y<=p.y+p.h);
      return atCenter?.index??null;
    }
    function focusTile(index=plan?.focalIndex) {
      if(!plan||!Number.isInteger(index)||!plan.placements[index])return;
      focusIndex=index;fitMode='tile';fitCurrent();
    }
    function zoom(factor,anchor){if(!camera)return;fitMode='free';camera=NEONCamera.zoomAt(camera,factor,anchor);render();}
    function pan(dx,dy){if(!camera)return;fitMode='free';camera=NEONCamera.pan(camera,dx,dy);render();}
    function applyCandidate(tile,c) {
      tile.style.width=px(c.width);NEONTileLayout.apply(tile,c);
    }
    function place(current) {
      grid.style.width=px(current.width);grid.style.height=px(current.height);
      for(const p of current.placements) {
        const tile=tiles[p.index];
        tile.style.left=px(p.x);tile.style.top=px(p.y);tile.style.minHeight=px(p.h);
        tile.toggleAttribute('data-ex-spatial-focal',p.index===current.focalIndex);
      }
      grid.classList.remove('ex-spatial-measuring');
    }
    function layout() {
      if(stopped||!grid.isConnected)return;
      if(tiles.some(t=>t.parentElement!==grid)||grid.children.length!==tiles.length)throw new Error('Tiles changed; remount the spatial canvas');
      grid.classList.add('ex-spatial-measuring');grid.style.transform='none';
      grid.style.width=px(referenceWidth);grid.style.height='auto';
      const choices=tiles.map((tile,i)=>{
        restoreStyle(tile,oldStyles[i]);NEONTileLayout.reset(tile);
        const preferred=Math.round((referenceWidth+gap)*span(tile)/12-gap);
        const widths=[...new Set([...factors.map(f=>Math.round(Math.max(200,Math.min(referenceWidth,preferred*f)))),referenceWidth])].sort((a,b)=>a-b);
        tile.style.width=px(preferred);
        const measured=selectCandidates(NEONTileLayout.measure(tile,widths),preferred);
        if(!measured)throw new Error('No valid tile geometry');
        applyCandidate(tile,measured.base);
        return measured;
      });
      const items=tiles.map((tile,i)=>({...dimensions(tile),kind:kind(tile),
        variants:choices[i].variants.map(c=>({w:c.width,h:c.height+2,layout:c}))}));
      const baselineOverflow=tiles.map(overflow);
      const opts={gap,targetAspect,focalIndex};
      // Reuse only identical planner inputs on this grid. Always remeasure
      // live content and recheck the selected geometry after switching views.
      const signature=JSON.stringify([items,opts,allowTradeoff]);
      const cached=plans.get(grid);
      let next=cached?.signature===signature?cached.plan:null;
      if(!next){
        const fixed=NEONFormationLayout.form(items,opts);
        next=NEONFormationLayout.adapt(items,fixed,{gap,targetAspect,allowTradeoff});
        plans.set(grid,{signature,plan:next});
      }
      // Apply exactly the measured layout token and verify the live content.
      for(const p of next.placements)if(p.variant)applyCandidate(tiles[p.index],items[p.index].variants[p.variant-1].layout);
      if(next.placements.some(p=>{const d=dimensions(tiles[p.index]);return d.w!==p.w||d.h>p.h||overflow(tiles[p.index])>baselineOverflow[p.index];})) {
        // Native content can change height after a measurement (e.g. font loading).
        // Restore the reference tokens and pack actual rectangles instead of clipping.
        plans.delete(grid);
        for(let i=0;i<tiles.length;i++)applyCandidate(tiles[i],choices[i].base);
        next=NEONFormationLayout.form(tiles.map(t=>({...dimensions(t),kind:kind(t)})),opts);
        next={...next,placements:next.placements.map(p=>({...p,variant:0}))};
      }
      plan=next;place(plan);
      if(plan.placements.some(p=>{const t=tiles[p.index];return t.offsetWidth!==p.w||t.offsetHeight>p.h+1;}))
        throw new Error('Live tile geometry does not fit its formation');
      const size=viewportSize();
      camera=camera?NEONCamera.resize(camera,size.width,size.height):NEONCamera.create(size);
      if(fitMode==='tile'&&!plan.placements[focusIndex]){fitMode='overview';focusIndex=null;}
      fitCurrent();
    }
    function fail(error){stop();onError(error);}
    function refresh() {
      if(stopped||frame!==null)return;
      frame=view.requestAnimationFrame(()=>{frame=null;try{layout()}catch(error){fail(error)}});
    }
    function resized() {
      if(stopped||!camera)return;
      const size=viewportSize();
      if(size.width===camera.width&&size.height===camera.height)return;
      camera=NEONCamera.resize(camera,size.width,size.height);fitCurrent();
    }
    function local(e){const r=frameBox.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
    function onWheel(e) {
      if(!camera||!e.deltaY)return;
      e.preventDefault();
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?camera.height:1);
      if(!e.ctrlKey&&!e.altKey&&e.target.closest('.ex-tile')){
        pan(0,-delta);
        return;
      }
      zoom(Math.exp(-Math.max(-600,Math.min(600,delta))*.002),local(e));
    }
    function down(e) {
      if(drag||!camera||!(e.target===background||e.target===viewport||e.button===1)||
         (e.button!==0&&e.button!==1))return;
      if(e.pointerType==='mouse')e.preventDefault();
      drag={id:e.pointerId,x:e.clientX,y:e.clientY};viewport.setPointerCapture(e.pointerId);
      viewport.classList.add('ex-spatial-dragging');
    }
    function move(e){if(drag?.id!==e.pointerId)return;pan(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY;}
    function up(e){if(drag?.id!==e.pointerId)return;drag=null;viewport.classList.remove('ex-spatial-dragging');
      if(viewport.hasPointerCapture(e.pointerId))viewport.releasePointerCapture(e.pointerId);}
    function key(e) {
      if(e.target!==viewport||e.ctrlKey||e.metaKey||e.altKey)return;
      const actions={ArrowLeft:()=>pan(100,0),ArrowRight:()=>pan(-100,0),ArrowUp:()=>pan(0,100),ArrowDown:()=>pan(0,-100),
        '+':()=>zoom(1.25),'=':()=>zoom(1.25),'-':()=>zoom(.8),Home:overview,Enter:()=>focusTile()};
      if(Object.hasOwn(actions,e.key)){e.preventDefault();actions[e.key]();}
    }
    function doubleClick(e){const tile=e.target.closest('.ex-tile>header')?.parentElement;
      if(tile&&tiles.includes(tile)){e.preventDefault();focusTile(tiles.indexOf(tile));}}
    function focused(e){
      const tile=e.target.closest('.ex-tile'),index=tiles.indexOf(tile);
      if(index<0||!camera||!plan||grid.classList.contains('ex-spatial-measuring'))return;
      const r=e.target.getBoundingClientRect(),v=frameBox.getBoundingClientRect();
      if(r.left<v.left||r.top<v.top||r.right>v.right||r.bottom>v.bottom)focusTile(index);
    }
    const observer=new view.ResizeObserver(resized);
    function stop() {
      if(stopped)return;stopped=true;observer.disconnect();
      if(frame!==null)view.cancelAnimationFrame(frame);
      doc.fonts?.removeEventListener('loadingdone',refresh);
      grid.removeEventListener('toggle',refresh,true);grid.removeEventListener('dblclick',doubleClick);
      grid.removeEventListener('focusin',focused);
      viewport.removeEventListener('wheel',onWheel);viewport.removeEventListener('keydown',key);
      viewport.removeEventListener('pointerdown',down);viewport.removeEventListener('pointermove',move);
      for(const name of ['pointerup','pointercancel','lostpointercapture'])viewport.removeEventListener(name,up);
      grid.classList.remove('ex-spatial-world','ex-spatial-measuring');restoreStyle(grid,oldGridStyle);
      for(let i=0;i<tiles.length;i++){NEONTileLayout.reset(tiles[i]);restoreStyle(tiles[i],oldStyles[i]);
        if(oldFocal[i]===null)tiles[i].removeAttribute('data-ex-spatial-focal');else tiles[i].setAttribute('data-ex-spatial-focal',oldFocal[i]);}
      if(grid.parentNode===frameBox){
        if(shell.parentNode===parent)parent.insertBefore(grid,shell);else frameBox.removeChild(grid);
      }
      shell.remove();mounts.delete(grid);
    }
    button('Fit all','Fit all tiles',overview);button('Focus','Focus central tile',()=>focusTile());
    button('−','Zoom out',()=>zoom(.8));button('+','Zoom in',()=>zoom(1.25));tools.append(status);
    if(onRead)button('Read as sheet','Read this cloud as a sheet',()=>{
      if(!stopped)onRead(readingIndex());
    });
    shell.append(tools,viewport);viewport.append(background);
    if(fill)viewport.append(frameBox);
    parent.insertBefore(shell,grid);frameBox.append(grid);
    grid.classList.add('ex-spatial-world');mounts.set(grid,stop);
    viewport.addEventListener('wheel',onWheel,{passive:false});viewport.addEventListener('keydown',key);
    viewport.addEventListener('pointerdown',down);viewport.addEventListener('pointermove',move);
    for(const name of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(name,up);
    grid.addEventListener('toggle',refresh,true);grid.addEventListener('dblclick',doubleClick);
    grid.addEventListener('focusin',focused);
    doc.fonts?.addEventListener('loadingdone',refresh);observer.observe(frameBox);
    try{layout();restoreView(initialView);}catch(error){stop();throw error;}
    function focusViewport(){
      if(stopped)return;
      viewport.focus({preventScroll:true});
      shell.scrollIntoView({block:'nearest'});
    }
    return Object.freeze({stop,overview,focusTile,zoom,pan,refresh,getView,focusViewport,
      getCamera:()=>camera,getPlan:()=>JSON.parse(JSON.stringify(plan))});
  }
  return Object.freeze({mount,selectCandidates,supportsFill:typeof CSS!=='undefined'&&CSS.supports('grid-template-rows','subgrid')});
})();
