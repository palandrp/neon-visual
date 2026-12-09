# Diagram engine

## Boundary

The module owns diagram structure, semantic invariants, automatic layout and SVG
presentation. It does not own documents, localization, storage, MCP, navigation
or authentication. The host owns document size limits, tile placement, shared
field validation and registered asset membership.

| Port | Contract |
| --- | --- |
| `diagrams.variants(base, slug, tone, asset_id)` | Closed JSON Schema tile variants using the host's common fields |
| `diagrams.validate(tile)` | Check semantic invariants after structural validation; raise `DiagramError` on failure; ignore unrelated tile types |
| `diagrams.capabilities()` | JSON-compatible discovery metadata and semantic rules |
| `NEONDiagrams.kinds` | Immutable list of owned tile types |
| `NEONDiagrams.layout(tile)` | Deterministic JSON-compatible geometry for a validated automatic tile (node-based, sequence, packet or range model); `null` otherwise |
| `NEONDiagrams.render(tile, {renderIcon})` | SVG and accessible description as HTML markup; empty string for unsupported types |

The browser port accepts an injected trusted icon provider with the signature
`renderIcon(id, {x,y,size})`. The diagram engine neither fetches nor inspects
artwork. The provider may return an empty string. The module has no runtime
network or external JavaScript dependencies. The host includes `diagrams.js`
and `diagrams.css` and supplies theme variables and a scrollable tile width.
The legacy graph keeps its original coordinates and CSS classes.

## Document contract

All diagram tiles use the standard tile header fields and `caption`. Node-based
diagrams require `id`, `lines` and `tone` per node; `icon` is optional. Legacy
`graph` nodes also require `x`, `y`, `w` and `h`; the tile requires `edges`.

| Type | Additional fields | Limits |
| --- | --- | --- |
| `cycle` | `nodes`, `center` | 3–8 ordered nodes; closing edge implicit |
| `loop` | `nodes`, `split`, `labels` | Two ordered lobes of 2–5 nodes each; closing edges implicit |
| `hierarchy` | `nodes`, `edges` | 2–14 nodes, one rooted tree, maximum five levels |
| `architecture` | `nodes`, `edges`; node `layer`, optional `object` | 2–14 nodes; layers 0–4, contiguous; maximum four nodes per layer |
| `sequence` | `participants`, `messages`, optional `numbering`, `status` | 2–6 participants; 1–24 ordered events |
| `packet-header` | `row_bits`, `rows`, optional `tail` | 8–64 bits per row; 1–16 rows; up to 99 fields including tail |
| `segmented-range` | `interval`, `domain`, `unit`, `segments`, optional `continuation` | 1–24 ordered integer intervals |

Node-based automatic diagrams have 1–3 lines per node, up to 24 characters each.
Edges use `{from,to}` referencing distinct node IDs; duplicates are rejected. Tree edges
point from parent to child. Architecture edges support forward, backward and
same-layer relationships. Layer and node order determine placement. Routing is
bounded and deterministic, not a general edge-crossing optimizer. Dense diagrams
may require internal horizontal scrolling. Label fit is approximate.

Architecture nodes can use either a registered icon or a built-in object:

| `object.kind` | Required parameters |
| --- | --- |
| `service`, `database`, `load-balancer` | None |
| `cluster`, `replicas`, `queue` | `count` (integer 1–6) |
| `circuit-breaker` | `state` (`open` or `closed`) |

All other object parameters are rejected. Geometry and markup cannot be supplied
by the agent. Localizations retain identifiers, ordering, links, icons, layers
and object parameters; only labels, captions and explanatory text change.

The rendering port consumes validated documents and escapes user text. The host
must not pass unchecked data or an untrusted icon provider. There are no SVG,
HTML, URL or script fields in the contract.

## Sequence diagrams (VIS-001, Visual 0.1.1)

Participants are ordered left to right; events run top to bottom. Repeated
endpoint pairs are valid. The renderer computes geometry. `caption` is required
and may be empty.

| Object | Required fields | Optional fields |
| --- | --- | --- |
| Participant | `id`, `label` (1–48), `tone` | `icon`, `detail` (1–120) |
| Event | `id`, `kind`, `from`, `label` (1–100), `tone` | `to`, `detail` (1–360), `channel`, `outcome` |
| Terminal status | `label` (1–100), `tone` | `detail` (1–360) |

IDs are slugs. Participant IDs and event IDs are unique within their respective
arrays. Labels and supplied details must not be blank. `kind: message` requires a
known `to` distinct from `from`; `kind: action` identifies a local action at `from`
and must omit `to`, `channel` and `outcome`. `outcome` defaults to `delivered`;
`lost` stops the arrow before the recipient and draws a red cross instead of an
arrowhead, independent of the event tone. `channel: front-channel` uses a dashed
arrow; `direct` uses a solid arrow. Both show the channel label; omit channel when
unspecified. `numbering: steps` (default) numbers events from 1; `none` suppresses automatic
numbering. To retain source numbering such as 4a/4b, set `numbering: none` and
include step labels in `label`.
`status` renders as a terminal band, not a message.

```json
{
  "type": "sequence", "id": "exchange", "title": "Request and reply",
  "span": 6, "tone": "cyan", "caption": "",
  "participants": [
    {"id": "a", "label": "Caller", "tone": "blue", "icon": "lucide:laptop"},
    {"id": "b", "label": "Service", "tone": "green", "icon": "lucide:server"}
  ],
  "messages": [
    {"id": "prepare", "kind": "action", "from": "a", "label": "Prepare request", "tone": "blue"},
    {"id": "request", "kind": "message", "from": "a", "to": "b", "label": "Request", "tone": "cyan", "channel": "direct"},
    {"id": "reply", "kind": "message", "from": "b", "to": "a", "label": "Response", "tone": "green"}
  ],
  "status": {"label": "Complete", "tone": "green"}
}
```

`NEONDiagrams.layout(tile)` returns `{width,height,participants,messages,lifelineEnd,status}`
for a sequence. Participant positions and event blocks include wrapped label/detail
lines. Message geometry includes `fromX`, `toX`, `endX` and `lineY`. Actions
render an actor label and lifeline anchor, without an arrow. Rows expand for
wrapped text; labels may extend beyond the arrow endpoints. Narrow tiles scroll
horizontally within a keyboard-focusable region at native text size. Use a wider
tile for four or more participants. The SVG includes an escaped ordered `<desc>`.
Activation bars, nested fragments and conditional branches are not supported.

For translations retain participant/event IDs and order, event kind, endpoints,
channel, outcome, tones, icons and numbering, and status tone. Translate only
labels, details and captions; preserve protocol fields and values. The fixture
gallery includes TCP and OAuth scenarios in EN/RU. OAuth redirect step 4 is split
into 4a/4b; the other original step numbers are retained as label text.

## Packet headers (VIS-002, Visual 0.1.2)

`row_bits` is a multiple of eight between 8 and 64. `rows` contains 1–16
ordered arrays of 1–16 fixed fields. Each field has `id`, `bits` (1–64),
`label` (1–80 characters), `tone`, optional `short_label` (1–16), and optional
`detail` (1–240). Each row must sum to `row_bits`. IDs are unique across all
rows and the optional tail; at most 99 fields in total. Labels and supplied
short labels and details must not be blank.

The optional `tail` follows all fixed rows. It has `id`, `label`, `tone`,
`min_bytes` (0–4096), `max_bytes` (1–4096), `step_bytes` (1–4096), and optional
`detail`. The maximum must exceed the minimum, and their difference must be a
multiple of the step. Permitted lengths are `min_bytes + n * step_bytes`,
including both endpoints. Omit `tail` for a fixed-length header. The dashed
full-width tail is schematic and does not consume a fixed row or imply scale.

```json
{
  "type": "packet-header", "id": "example-header", "title": "Example header",
  "span": 6, "tone": "cyan", "row_bits": 16, "caption": "",
  "rows": [
    [
      {"id": "kind", "bits": 4, "label": "Type", "tone": "blue"},
      {"id": "length", "bits": 12, "label": "Length", "tone": "green"}
    ]
  ],
  "tail": {"id": "options", "label": "Options", "tone": "amber",
           "min_bytes": 0, "max_bytes": 8, "step_bytes": 2}
}
```

`NEONDiagrams.layout(tile)` returns `{width,height,pitch,rows,tail,ticks,
fixedBytes,minBytes,maxBytes}`. Fixed rectangles have width `bits * pitch` and
no gaps. `startBit` and `endBit` are inclusive, zero-based offsets within each
row; `row` and the numbered legend key are one-based. The ruler indicates bit
positions, not byte order or endianness. Fixed size is `row_bits * rows.length / 8`;
minimum and maximum sizes include the tail bounds. Labels that cannot fit use
an optional short label or a numbered legend reference. All field labels, bit
ranges and details remain visible in the adjacent legend. Internal horizontal
scroll preserves the native diagram text size on narrow tiles; use a wider span
for 32- or 64-bit rows. The variable tail has no bit position or fixed bit width.

For translations preserve row and field order, IDs, bit lengths, row width,
tail bounds and step, tones and icon. Translate title, labels, short labels,
details and caption. The TCP fixture retains the source's historical 3 reserved
bits / 9 flags including NS; it is not the only TCP header convention. UDP is a
fixed-length fixture. Neither case introduces protocol-specific renderer code.

## Segmented ranges

`interval` is `inclusive` ([start, end]) or `half-open` ([start, end)).
`domain` contains `start` and `end`; both are integers in [-10^12, 10^12].
All segments use the same convention and lie within the domain. Inclusive
intervals permit start = end (one unit); half-open intervals require start < end.
Segments must be ordered by start and must not overlap. Gaps are permitted.

Each segment has a unique slug `id`, `start`, `end`, `label` (1–80 characters),
`tone` and optional `detail` (1–240). Labels and supplied details must not be
blank. `unit` is a string of 0–32 characters. Optional `continuation` is
`none` (default), `before`, `after` or `both`. It denotes undisplayed material
outside the domain, not additional numeric intervals.

```json
{
  "type": "segmented-range", "id": "window", "title": "Window",
  "span": 4, "tone": "cyan", "interval": "inclusive",
  "domain": {"start": 1, "end": 2000}, "unit": "B",
  "segments": [
    {"id": "acked", "start": 1, "end": 1000, "label": "Acknowledged", "tone": "green"},
    {"id": "sent", "start": 1001, "end": 2000, "label": "In flight", "tone": "amber"}
  ],
  "continuation": "both", "caption": "Displayed interval only."
}
```

`NEONDiagrams.layout(tile)` returns `{width,height,left,plotWidth,scale,y,h,
segments,gaps,before,after}`. Each segment and gap has `x`, `y`, `w`, `h`;
segment records also have a one-based legend `key`. Scale is constant across
the numeric domain. Inclusive size is end − start + 1; half-open size is
end − start. Gaps have no assigned status. Continuation markers are outside
the scaled area. The visible legend retains labels, bounds, units and details
regardless of rectangle width. Subpixel segments may not be discernible in the
strip; their exact values remain in the legend. Narrow tiles scroll internally
without shrinking diagram text. Wrapped or cyclic intervals are not supported.

Translate title, labels, details and caption. Preserve IDs, order, interval,
domain, endpoints, unit, tones, icon and continuation.

## Tests

```sh
python3 -m unittest discover -s tests -p test_diagrams_unit.py -v
node tests/test_diagrams.js
python3 -m unittest discover -s tests -p test_sequence.py -v
node tests/test_sequence.js
python3 tests/browser_sequence.py
python3 -m unittest discover -s tests -p test_packet.py -v
node tests/test_packet.js
python3 tests/browser_packet.py
python3 -m unittest discover -s tests -p test_range.py -v
node tests/test_range.js
python3 tests/browser_range.py
```

The sequence, packet and range browser tests use HTTP and the gallery CSP by default. Set
`NEON_VISUAL_BROWSER_OFFLINE=1` only when loopback navigation is blocked; that
mode runs the same geometry checks with a fixture transport stub and does not
test CSP.

For isolated development use this module, `static/diagrams.js`, `static/diagrams.css`,
the shared contract files listed in [Architecture](../../docs/architecture.md),
`tests/diagram_fixture.json`, `tests/test_diagrams_unit.py` and `tests/test_diagrams.js`.
Standalone browser tests are in `tests/browser_smoke.py` and
`tests/browser_sequence.py`, `tests/browser_packet.py` and `tests/browser_range.py`. Network transport and failure handling are outside
the local rendering port.
