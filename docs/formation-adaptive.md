# Adaptive formation geometry

The experimental formation planner can select a measured width and height for
an existing tile. It keeps the fixed-geometry result as a fallback. This port
is independent of the browser, viewport dimensions and the document schema.
The gallery still uses the existing sheet renderer.

## Planner

```javascript
const options = {gap: 8, targetAspect: 1.6};
const items = [
  {w: 100, h: 20, variants: [{w: 50, h: 40}]},
  {w: 100, h: 200, kind: 'cycle'},
  {w: 100, h: 20, variants: [{w: 50, h: 40}]}
];
const fixed = NEONFormationLayout.form(items, {...options, focalIndex: 1});
const plan = NEONFormationLayout.adapt(items, fixed, options);
const metrics = NEONFormationLayout.evaluateAdaptive(items, plan, options);
```

Each item accepts up to ten additional `{w,h}` pairs in the same CSS pixel
units as its reference dimensions. The caller must supply alternatives for
the same content that satisfy its readability and overflow requirements.
The planner cannot measure or validate typography. It never interpolates
rectangle dimensions or rotates or scales a tile during adaptation.

`adapt(items, fixed, {gap=8,targetAspect=1.6,allowTradeoff=false}={})`
requires the fixed plan produced by `form` using the same items, gap and target
aspect. It returns a plan with the usual fields and a `variant` index on every
placement. Index zero selects the item's original geometry; index `n` selects
`items[index].variants[n-1]`. Focal identity and dimensions remain fixed.
`form` and `evaluate` retain their fixed-geometry behavior. `fit` preserves
variant indices when it returns a scaled plan.

`evaluateAdaptive(items, plan, {gap=0,targetAspect=1.6}={})` validates the
variant selection, dimensions and gaps. In addition to the existing formation
metrics it returns `tileArea`, `boxArea` (square CSS pixels), `tileAreaRatio`
(relative to the original tile area), `changedTiles`, `voidRatio` and
`largestVoid`. The existing score formula uses the selected tile areas, so
compare absolute areas alongside the normalized scores.

The search tries batches of small-area, narrow or short variants, individual
variant replacement at nearby contact coordinates, and reflow along the
reference formation's separating axes. It also tries axis compaction. The
bounded search retains up to three states per level for up to four levels.
Intermediate states may increase total tile area or bounding area by up to
10%. Every considered plan must satisfy the minimum gaps.

A returned variant plan must not increase bounding area, absolute unused
area, empty ratio, either inversion count, cost or cavity ratios, or reduce
hull utilization, relative to the fixed plan. The anchor allowance and
consecutive-neighbor and focal-diagonal constraints from group compaction
also apply. The total tile area may grow by at most 10%, and if it grows,
bounding area must decrease by more than 0.5%. This prevents a plan from
winning solely by enlarging tile boxes to fill empty space.

By default, aspect deviation, focal distance and normalized route length
must also not increase. `allowTradeoff: true` permits increases of 0.03,
0.025 and 0.015 respectively in these dimensionless metrics. It leaves the
other constraints unchanged. The fixed geometry is returned if no variant
plan qualifies. The limits and search depth are experimental.

## Measurement report

Run against the composition corpus in the current checkout:

```sh
python tests/layout_quality_report.py --composition-corpus > /tmp/v06-quality.json
python tests/adaptive_formation_report.py /tmp/v06-quality.json --browser > /tmp/adaptive.json
```

`--browser` measures seven candidate widths per tile (65%, 80%, 90%, 100%,
115%, 130% and 150% of its reference width, rounded to CSS pixels) using
`NEONTileLayout.measure` at the reference viewport. Only valid candidates
with zero internal horizontal overflow are eligible. `NEONTileLayout.choose`
selects one candidate per width. The report retains the chosen layout token
for each measured alternative. It checks fixture identity and reference
geometry before measuring. If the reference geometry differs, regenerate the
layout quality report. The browser executable follows `CHROMIUM_PATH`.

Without `--browser`, the report collects the scroll-free desktop rectangles
already present in the layout quality report. This mode tests geometry only:
those measurements were made at different viewports and contain no internal
layout tokens. They must not be treated as verified renderer configurations.

Use `--focal sre=5 --focal sre.ru=5` for the hinted corpus and
`--allow-tradeoff` for the experimental acceptance mode. Each report contains
the fixed and adaptive plans, all available variants, measurements and
separate planner timings. The Python report cross-checks closed cavities.
The adaptive timing excludes candidate measurement and the fixed planner.

## Spatial canvas

The fixture gallery offers a Spatial canvas option. It measures the tile
candidates in world coordinates, applies the selected layout tokens and
packs the live tile elements. It retains the fixed formation if the selected
geometry does not match the live content. Existing scrollable primitives
retain their scroll regions.

Consumers can mount the canvas on an unmanaged, connected `.ex-grid`
by loading the standard renderer and layout assets plus
`formation-layout.js`, `camera.js`, `spatial-canvas.js` and
`spatial-canvas.css`:

```js
const canvas = NEONSpatialCanvas.mount(grid);
canvas.overview();               // fit the entire formation
canvas.focusTile();              // fit the central tile
canvas.focusTile(2);             // fit a specific tile by document index
canvas.zoom(1.25);               // zoom about the viewport center
canvas.pan(100, 0);              // move the world right by CSS screen pixels
canvas.refresh();                // remeasure after content changes
canvas.stop();                   // restore the original grid and nodes
```

The canvas uses the default reference width of 1888 CSS pixels and accepts
`referenceWidth`, `gap`, `targetAspect`, `focalIndex`, `allowTradeoff` and
`onError` options. Bounded geometry tradeoffs are enabled by default;
set `allowTradeoff: false` for strict acceptance. Mount only after the
consumer has stopped other layout observers. Remount after changing the tile
set. `getPlan()` returns a snapshot of world rectangles; `getCamera()` returns
the immutable camera state. Use `getView()` to capture the fit mode, tile
index and free camera position. Pass that snapshot as `initialView` when
remounting the same revision. The optional `onRead(index)` handler adds
a **Read as sheet** action for this formation. It receives the focused tile
index, the tile under the camera center in free mode, or `null` for the
overview or empty space. The consumer owns the reading view and its lifetime.

Resizing the viewport does not repack the world.
Font loading and detail expansion request a new measurement.

Drag the empty canvas or use the middle mouse button to pan; scroll over the
background (or hold Ctrl/Alt over a tile) to zoom. Double-click a tile heading
to focus it. The camera toolbar and keyboard controls provide the same
operations without modifying the source document. Normal tile scroll regions
and native interactive elements remain usable.
