'use strict';
const fixtures = new Set(['devops','devops.ru','sre','sre.ru','diagram_fixture','chart_fixture','sequence_tcp','sequence_tcp.ru','sequence_oauth','sequence_oauth.ru','packet_fixture','packet_fixture.ru','range_fixture','range_fixture.ru','chart_annotations','chart_annotations.ru']);
let request = 0;
let stopLayout = null;
function updateLayout() {
  stopLayout?.();
  stopLayout = null;
  const spatial = document.querySelector('#spatial-layout');
  const jointBox = document.querySelector('#joint-layout');
  const joint = jointBox.checked;
  const semantic = document.querySelector('#semantic-layout');
  const sheet = document.querySelector('#adaptive-sheet');
  const adaptive = document.querySelector('#adaptive-layout');
  jointBox.disabled=spatial.checked;
  semantic.disabled = spatial.checked || joint;
  sheet.disabled = spatial.checked || joint || semantic.checked;
  adaptive.disabled = spatial.checked || joint || semantic.checked || sheet.checked;
  if (spatial.checked) {
    try {
      const canvas=NEONSpatialCanvas.mount(document.querySelector('#tiles'),{
        onError(error){spatial.checked=false;updateLayout();console.warn('Spatial canvas unavailable.',error);}
      });
      stopLayout=canvas.stop;
      return;
    } catch(error) {
      spatial.checked=false;updateLayout();console.warn('Spatial canvas unavailable.',error);return;
    }
  }
  if (joint) {
    stopLayout = NEONSheetLayout.observe(document.querySelector('#tiles'), {jointPlanner:NEONJointLayout.compose});
  } else if (semantic.checked) {
    stopLayout = NEONSheetLayout.observe(document.querySelector('#tiles'), {planner:NEONSemanticLayout.compose});
  } else if (sheet.checked) {
    stopLayout = NEONSheetLayout.observe(document.querySelector('#tiles'));
  } else if (adaptive.checked) {
    stopLayout = NEONTileLayout.observe(document.querySelector('#tiles'));
  }
}
async function preview() {
  const name = document.querySelector('#fixture').value;
  if (!fixtures.has(name)) return;
  const current = ++request;
  const status = document.querySelector('#status');
  try {
    const response = await fetch(`examples/${name}.json`, {cache: 'no-store'});
    if (!response.ok) throw new Error('Fixture unavailable');
    const doc = await response.json();
    if (current !== request) return;
    document.querySelector('#title').textContent = doc.title;
    document.querySelector('#subtitle').textContent = doc.subtitle;
    stopLayout?.();
    stopLayout = null;
    document.querySelector('#tiles').innerHTML = doc.tiles.map((tile,index)=>NEONVisual.renderTile(tile,index)).join('');
    updateLayout();
    status.textContent = `${doc.tiles.length} tiles · bundled fixture`;
  } catch (error) {
    if (current === request) status.textContent = 'Cannot render fixture: ' + error.message;
  }
}
document.querySelector('#fixture').addEventListener('change',preview);
document.querySelector('#adaptive-layout').addEventListener('change',updateLayout);
document.querySelector('#adaptive-sheet').addEventListener('change',updateLayout);
document.querySelector('#semantic-layout').addEventListener('change',updateLayout);
document.querySelector('#joint-layout').addEventListener('change',updateLayout);
document.querySelector('#spatial-layout').addEventListener('change',updateLayout);
window.addEventListener('beforeprint',()=>{stopLayout?.();stopLayout=null;});
window.addEventListener('afterprint',updateLayout);
preview();
