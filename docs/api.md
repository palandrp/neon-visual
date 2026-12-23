# API reference

Consumers pin a Visual release and use the contracts from that checkout.
Visual does not own the document envelope, localization linkage, storage,
HTTP transport or application shell.

## Runtime metadata

```python
from neon_visual import version_info

metadata = version_info()
```

| Key | Type | Meaning |
| --- | --- | --- |
| `visual_version` | string | Loaded package version (`neon_visual.__version__`) |
| `visual_api` | integer | Public API version (`API_VERSION`) |
| `visual_schema_version` | integer | Tile schema version (`SCHEMA_VERSION`) |

The function returns a new dictionary and requires no checkout or generated
files. Consumers expose these values through their own runtime API and UI.

## Contracts

| Resource | Purpose |
| --- | --- |
| [Capabilities](../contracts/capabilities.json) | Supported tile types and semantic constraints |
| [Tile schema](../contracts/visual.schema.json) | Structural validation |
| [Compatibility](../contracts/compatibility.json) | Release and contract versions |
| [Asset index](../contracts/asset-index.json) | Registered asset metadata |
| [Diagrams](../neon_visual/diagrams/CONTRACT.md) | Diagram contracts, validation and rendering |
| [Charts](../neon_visual/charts/CONTRACT.md) | Quantitative tile contracts and rendering |
| [Asset registry](../neon_visual/visual_assets/CONTRACT.md) | Registry and icon rendering ports |
| [Authoring](authoring.md) | Tile composition and validation |

## Validation and rendering

```python
from neon_visual.schema import validate_tiles

validate_tiles(tiles)
```

Validation checks structure, semantic constraints and registered asset
references. Invalid tiles raise `neon_visual.schema.ValidationError`.
The consumer validates the document envelope separately.

The browser port exposes `NEONVisual.kinds` and
`NEONVisual.renderTile(tile, index)`. Pass validated tiles and a zero-based
index. Load the Visual browser resources from the same pinned checkout;
the host supplies theme tokens and the surrounding layout.

## Tile layout

Load `static/tile-layout.js` and `static/tile-layout.css` after the rendering
resources. `NEONTileLayout` operates on mounted `renderTile` elements.

- `measure(tile, widths, {contentAware=false}={})` returns geometry candidates for 1–12 positive CSS
  pixel widths (border box). It does not change the mounted tile. With
  `contentAware: true`, candidates also contain `contentSlack` in CSS px².
- `choose(candidates)` selects a valid candidate at one width, preferring less
  internal horizontal scroll, then smaller height and bounding-box slack.
  Returns `null` when none is valid.
- `apply(tile, candidate)` changes internal layout without assigning sheet
  position or width. `reset(tile)` restores renderer layout.
- `optimize(tile)` measures and applies a candidate at its current width.
- `observe(container)` optimizes its current direct tile children and tracks
  width changes. Call the returned cleanup function before replacing children.
- `contentSlack(tile)` measures unused rectangular space beside SVG graphics
  and paired content regions, including viewBox letterboxing, and excess
  horizontal space shared by all cells in a table column, in CSS px².
  The estimate excludes normal reading gutters.

Candidates contain `width`, `height`, `overflowX` (sum of internal scroll
width excesses), `slack` (unused bounding-box area beside graphics and in
paired regions), `valid`, `placement`, `sideFraction`, `columns`, `orientation` and `vectorWidth`.
Measurements use the mounted theme and viewport. Remeasure after typography
or width changes. SVGs with intrinsic text geometry retain native size;
scalable diagrams and non-annotated Cartesian charts use a 12 CSS px
text-size floor. Tile layout alone does not assign widths or sheet positions.
Existing `renderTile` output is unchanged.

## Sheet layout

Load `static/sheet-layout.js` and `static/sheet-layout.css` after the tile
layout resources. `NEONSheetLayout.observe(container)` arranges the current
direct tile children of a mounted `.ex-grid` and returns a cleanup function.
The grid must use up to 12 equal-width columns. The responsive spans determine
tile widths; tile heights are measured after internal layout optimization.
The engine preserves DOM order and orders tile origins top-to-bottom, then
left-to-right. Sheet height follows content. Unsupported grid configurations
retain the original grid layout.

Call the cleanup function before replacing tiles or changing layout modes.
Do not use `NEONTileLayout.observe` on the same children concurrently. Sheet
layout tracks container widths, tile heights and font changes. Cleanup restores
the renderer layout. The screen placement rules are not applied when printing.

`NEONSheetLayout.pack(items, columns, gap)` is a DOM-independent geometry port.
Pass up to 24 items with integer `span` and positive finite `height`, 1–12
columns and a nonnegative vertical pixel gap. The result contains `height` and
`placements` in input order, each with `column` (zero-based), `y` (CSS pixels),
`span` and `height`. The selected packing is no taller than sequential row
packing of the same rectangles.

## Semantic composition

Load `static/semantic-layout.js` after the sheet layout resources.

```javascript
const stop = NEONSheetLayout.observe(container, {
  planner: NEONSemanticLayout.compose
});
```

`compose(items, columns, gap, context)` returns a sheet plan in the same
format as `pack`. It preserves spans, heights and reading order. The
bounded search scores sheet height, consecutive-tile proximity, group
proximity, focal position and the positions of the first and last tiles.
The ordered packing is included in the search. A semantic plan may be
taller than that packing.

`context` contains `columnWidth` and `columnGap` in CSS pixels (defaults
160 and `gap`). The observer supplies these values and each item's `kind`
(tile type). By default, the largest diagram, chart, flow or levels tile
is the focal element. A custom planner callback may supply a `group`
(string) or `importance` (number from 0 to 1) per item before calling
`compose`. Focal selection maximizes importance multiplied by measured area;
without an explicit importance, visual types receive weight 1 and other
types weight 0. Group proximity is evaluated
between consecutive members of the same group. These hints are not tile
DSL fields. Without group hints only the existing narrative order supplies
relationships.

`evaluate(items, columns, gap, plan, context)` scores a valid plan for the
same rectangles using the supplied hints. The result contains dimensionless
`heightRatio` (relative to `pack`), `route`, `groups`, `focus`, `anchors`
and `cost`. Lower cost is preferred. The score is a heuristic, not a
reading-order validator or a guarantee of minimum sheet height.

## Joint layout

Load `static/joint-layout.js` after the semantic layout resources.

```javascript
const stop = NEONSheetLayout.observe(container, {
  jointPlanner: NEONJointLayout.compose
});
```

The observer measures candidate widths near the responsive span and explores
additional compact widths for tables and tiles containing SVG graphics on
multicolumn sheets. If none permits a scroll-free layout, it extends the
search to the remaining grid widths. Candidates with equal scroll requirements
compete on height and unused content area. Single-column sheets prioritize
height. The planner selects width, internal layout and position together.
Document spans and DOM order are unchanged. Visual origin order is a preference on
multicolumn sheets and is preserved on single-column sheets. Sheet height
follows content.
Cleanup and resize behavior are the same as for sheet layout.
At viewport widths up to 1200 CSS pixels, a height-only window resize
does not trigger a new width search. Changes to measured tile dimensions
still trigger layout updates.

To switch views, call the current observer's cleanup function before
mounting the spatial canvas on the grid. Call the canvas controller's
`stop()` before attaching the joint observer again. Both views reuse
the same tile elements in document order.

`NEONJointLayout.compose(items, columns, gap, context)` accepts the sheet items
and context described above, with an additional `variants` array (0–10 per
item). Each variant contains `span`, `height`, `overflowX`, `slack` and an
optional `layout` value. The original item is variant 0; subsequent variants
are numbered from 1. The plan retains the selected variant and its `layout`
value in each placement. For each tile, only variants with the lowest
`overflowX` are eligible. Geometric and semantic packings of eligible
variants are included in the search.

`NEONJointLayout.evaluate(items, columns, gap, plan, context)` validates plan
geometry and scores it relative to the original items. In addition to semantic
metrics, it returns `order` (fraction of inverted origin pairs), `underfill`
(normalized vertical gaps within occupied columns), `emptyRatio` (unused
fraction of the sheet rectangle), `radial` (size-weighted distance penalty),
`overflow`, `slack` and `widthChange`. Complete-plan scoring also includes
`voidRatio` and `largestVoid` (enclosed empty area and largest enclosed
region, as fractions of the sheet area, excluding normal gutters) and
`contour` (normalized variation of the upper and lower column envelopes).
All are dimensionless. A lower score is preferred; the bounded search does
not guarantee a global optimum.

`NEONSemanticLayout.scorer(items, columns, gap, context)` exposes the fixed
`referenceHeight`, `focalIndex` (−1 if absent) and `score(placements, complete)`
for scoring prevalidated partial or complete placements against the same
reference geometry. The `complete` flag defaults to `true`.

## Spatial canvas sizing

`NEONSpatialCanvas.mount(grid)` uses a standalone viewport by default.
When `NEONSpatialCanvas.supportsFill` is true, a host can opt into
container sizing with `NEONSpatialCanvas.mount(grid, {fill: true})`.
Give the grid's parent a nonzero size and `position: relative`. The
surface fills that parent and the camera toolbar floats at the bottom.
Container sizing requires CSS grid subgrid support.

Keep host controls outside the grid as positioned siblings with a positive
stacking order. Set the following inherited CSS lengths on the parent when
controls cover the surface. Both default to zero.

- `--neon-canvas-top` reserves space above the camera's fit rectangle.
- `--neon-canvas-bottom` reserves space below the camera toolbar.

Leave space for the toolbar and a nonempty fit rectangle. Resizing the
rectangle updates overview and tile focus without changing the formation.
Free navigation preserves the world center and zoom. Call
`controller.focusViewport()` to restore keyboard navigation and
`controller.stop()` to return the grid to its original position.

Scrolling over a tile pans the canvas vertically at the current zoom.
Scrolling over the background zooms around the pointer. Hold Ctrl or Alt
to zoom over a tile as well.

## Formation geometry

`static/formation-layout.js` provides the geometry for the spatial
canvas in the gallery. It has no DOM dependencies. It accepts 1–24 measured
rectangles in narrative order, each with positive `w` and `h` in reference
CSS pixels, optional `kind` and optional `importance` (0–1).

`NEONFormationLayout.form(items, {gap=8, focalIndex, targetAspect=1.6, groupCompaction=true, multiState=true}={})` returns
`{width,height,focalIndex,placements}`. Placements retain their original
index, width and height, with nonnegative `x` and `y` and no overlap. An
explicit zero-based `focalIndex` takes precedence over importance; without
hints the largest visual rectangle is preferred. Formation uses a bounded,
deterministic search of contact positions and narrative directions, without
viewport dimensions or grid tracks. `targetAspect` is a preferred width/height
ratio (0.5–3). Candidate generation includes the original square-oriented
search and wider or narrower targets. Up to four passes relocate individual
rectangles without changing their dimensions, preserving the focal index and
minimum gap. The original V07.1 result remains eligible. Final selection
rejects worse empty area, hull utilization, aspect deviation or diagonal
inversions relative to that result. Focal distance may increase by at most
0.04 and top-left inversions by at most ceil(tile count / 4). Route and anchor
quality remain weighted objectives.

The final refinement tries rigid translations of consecutive tiles, nearby
rectangles and outer bands, paired exchanges, and axis compaction that
retains the separation order of overlapping projections. Up to six passes
select improvements using a lower bound before computing hull geometry.
Relative to the selected initial formation, refinement cannot increase
empty area, focal distance, normalized route length, either inversion count, aspect
deviation or cost, or reduce hull utilization (subject to floating-point
precision). Anchor error may increase by up to 0.01. Consecutive rectangle
edge distances are bounded by their initial values or twice the gap,
whichever is larger, plus 2.5% of the square root of total tile area.
Substantial crossings of the focal diagonal are rejected. These are
geometric constraints on narrative order; no semantic group metadata is
inferred. Set `groupCompaction: false` to measure the initial search alone.

Multi-state refinement starts from the greedy group result and searches up to
four levels, retaining at most five distinct states per level. It reuses the
group moves and tries individual reinsertion at contact coordinates near
narrative neighbors or the formation center. Separate shortlists favor cost,
compactness, hull utilization, reading order and focal/route quality. The
search can temporarily increase area (up to 15%), aspect deviation, focal
error or narrative inversions within fixed bounds. Every state retains tile
sizes, indices and minimum gaps. A returned improvement must pass the greedy
and initial results' metric limits and topology guards.
Anchor error remains bounded relative to both references. The total and largest
closed cavity ratios must not increase relative to the greedy result; the
cavity calculation absorbs the gap plus the report's subpixel tolerance.
The greedy result is returned if no improvement qualifies. Set `multiState: false`
to measure greedy group refinement alone. Disabling group compaction also
disables multi-state refinement.

`evaluate(items, plan, {gap=0, focalIndex=plan.focalIndex, targetAspect=1.6}={})` validates the
rectangles and returns dimensionless metrics, including unused area,
aspect deviation, focal distance, radial hierarchy, route, anchors and
reading inversions (both top-left origin order and diagonal center order).
`hullUtilization` is tile area divided by convex hull area;
`ellipticalCircularity` is circularity after dividing x coordinates by
`targetAspect`. `insideHullSlack` and `outsideHullSlack` are fractions of
bounding-box area. Inside slack includes ordinary gaps; the report measures
closed cavities separately. `cost` uses the new density-weighted objective;
`legacyCost` retains the V07.1 objective. Compare scores with identical
measured items, focal index and target aspect. The report accepts
`--target-aspect`, `--no-group-compaction` and `--no-multi-state`. It records
the score version, target aspect, refinement flags and planner SHA-256.

`fit(plan, {width,height,minScale=1,maxScale=1})` returns a uniformly scaled
plan with `scale`, `fitsWidth` and `fitsHeight`. The caller must establish
readable scale bounds; the function does not measure fonts or render text.
A false fit flag requires another layout or scrolling, not further shrinking.
