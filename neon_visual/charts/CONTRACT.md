# Chart Engine

Owns quantitative tile contracts, numerical invariants, geometry and rendering. It does not own document persistence, revisions, authentication, layout of the surrounding sheet, asset storage or diagram geometry.

## Ports

Python (`neon_visual.charts`):

- `variants(base, tone)` returns closed JSON Schema alternatives for the host DSL.
- `validate(tile)` checks semantic constraints after structural validation. Unknown tile types are ignored; invalid chart tiles raise `ChartError`.
- `capabilities()` returns contract metadata, limits and semantic rules.

Browser (`NEONCharts`):

- `kinds` is the immutable list of owned tile types.
- `layout(tile)` returns a JSON-serializable geometry model, or `null` for unsupported types. Deterministic; no DOM or network calls. The input must have passed server validation.
- `render(tile)` returns escaped HTML/SVG or an empty string for unsupported types. It uses host theme tokens and tile width. No dependency on another rendering module.

The host registers these ports in `visual_composition.py` and `static/renderer.js`; MCP discovery uses the registered metadata. A future remote layout adapter must preserve the semantic geometry and validation contract; transport is not part of this module.

## Data contracts

All tiles use host fields `id`, `title`, `span`, `tone` and optional `icon`. `type` selects the variant. `chart`, `metric` and `gauge` require `unit`, `data_kind`, `source`, `caption`. Use empty strings for unspecified unit or optional explanatory text; observed and derived values require nonblank provenance. Illustrative values are visibly labeled.

| Type | Fields and invariants |
| --- | --- |
| `chart` | `chart_type`, `series` (label, tone, values); `labels` except histogram; optional `thresholds` for line/bar; line-only annotations below |
| `metric` | `value`, `label` |
| `gauge` | `value`, `label`, `min`, `max`; closed interval and nonzero range |
| `formula` | `expression`, `variables` (symbol, meaning), `caption`; display only |

Chart subtypes:

- `bar`: grouped bars, zero baseline, 1–12 categories, 1–4 series.
- `line`: 2–24 ordered equally spaced categories, 1–4 series. Not a continuous time axis.
- `donut`: 2–7 categories, one nonnegative series, positive total. Slice areas encode fractions.
- `histogram`: one count series of 1–16 nonnegative integer counts; strictly increasing `bin_edges`, one more edge than counts. No `labels`. Height is count divided by bin width; area is proportional to count. `unit` describes the bins' measurement unit.
- `heatmap`: 1–12 categories, 1–6 rows (series), shared linear color scale and numeric values. Uniform values use the middle color.

Category and series labels are unique; lengths must agree. Up to three bar/line thresholds, with unique labels. Values are finite, bounded by ±1e12; nonzero magnitudes must be at least 1e-9. The data table preserves original values; chart labels may be rounded or shortened. Use distinct series tones. Dense plots may scroll within their tile.

Example:

```json
{
  "type": "chart", "id": "latency", "title": "Request latency", "span": 6, "tone": "blue",
  "chart_type": "line", "unit": "ms", "data_kind": "illustrative", "source": "", "caption": "Example only",
  "labels": ["09:00", "10:00", "11:00"],
  "series": [{"label": "p95", "tone": "cyan", "values": [120, 350, 180]}],
  "thresholds": [{"label": "Target", "tone": "amber", "value": 300}]
}
```

Translate labels, captions and explanatory text while retaining numerical values, units, chart type and provenance. Do not fabricate observations. A valid source string does not establish the accuracy of the data.

## Line chart annotations

The following fields are optional and accepted only by `chart_type: "line"`.
They do not alter the numeric domain or the category spacing.

| Field | Contract |
| --- | --- |
| `x_axis`, `y_axis` | Nonblank captions, 1–64 characters; `unit` remains the numeric unit. |
| `regions` | 1–6 ordered region objects. |
| `events` | 1–6 event objects, in presentation order. |

A region contains `id`, `label`, `tone`, `start_index`, `end_index` and optional
`detail`. Indices are zero-based positions in `labels`. Require
`0 <= start_index < end_index < len(labels)`. A region covers the span between
these two sample positions, not an extra category width. Adjacent spans may
share a boundary; overlaps, reversed spans and out-of-order regions are invalid.
Gaps remain unshaded.

An event contains `id`, `label`, `tone`, `index` and optional `series_index`
and `detail`. `index` references an existing category. Without `series_index`,
the marker denotes the category; with it, the marker also identifies the exact
sample in the zero-based series. Several events may refer to the same category.
Both arrays share one ID namespace. Labels (1–64 characters) and supplied
`detail` (1–240 characters) must not be blank.

```json
{
  "type": "chart", "id": "latency", "title": "Latency during rollout",
  "span": 6, "tone": "blue", "chart_type": "line", "unit": "ms",
  "data_kind": "illustrative", "source": "", "caption": "Example only",
  "labels": ["0", "1", "2", "3"],
  "series": [{"label": "p95", "tone": "cyan", "values": [40, 80, 60, 45]}],
  "x_axis": "Interval", "y_axis": "Latency (ms)",
  "regions": [{"id": "rollout", "label": "Rollout", "tone": "amber",
               "start_index": 1, "end_index": 3}],
  "events": [{"id": "peak", "label": "Peak", "tone": "red",
              "index": 1, "series_index": 0}]
}
```

For annotated line charts `NEONCharts.layout()` additionally returns
`annotations` with `regions` (including `x`, `w`, `code`, `lines`), `events`
(including `x`, `code`, `badgeX`, `badgeY` and, for sample anchors, `y`, `value`),
`phaseY`, `xLines` and `yLines`. Geometry is in SVG coordinates. The renderer
paints region backgrounds before the grid and series, and draws event guides
and sample markers. Numbered phase and event references correspond to a visible
legend with the full labels, category endpoints and sample values. Narrow phase
labels may be replaced by their reference code. Axis captions wrap; narrow tiles
scroll internally at native text size. The data table retains all series values.

Localize axis captions, annotation labels and details. Preserve annotation IDs,
array order, indices, tones, units, data values and provenance.

## Tests and context boundary

```sh
python3 -m unittest discover -s tests -p test_charts_unit.py -v
node tests/test_charts.js
python3 -m unittest discover -s tests -p test_chart_annotations.py -v
node tests/test_chart_annotations.js
python3 tests/browser_chart_annotations.py
```

For isolated development use this module, `static/charts.js`, `static/charts.css`, the shared contract files listed in [Architecture](../../docs/architecture.md), `tests/chart_fixture.json`, `tests/test_charts_unit.py` and `tests/test_charts.js`. Host integration is covered by the consumer and the standalone browser tests. The fixture is independent of the production catalog.
