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
| `NEONDiagrams.layout(tile)` | Deterministic JSON-compatible geometry for a validated automatic tile (node-based or sequence model); `null` otherwise |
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

## Tests

```sh
python3 -m unittest discover -s tests -p test_diagrams_unit.py -v
node tests/test_diagrams.js
python3 -m unittest discover -s tests -p test_sequence.py -v
node tests/test_sequence.js
python3 tests/browser_sequence.py
```

The sequence browser test uses HTTP and the gallery CSP by default. Set
`NEON_VISUAL_BROWSER_OFFLINE=1` only when loopback navigation is blocked; that
mode runs the same geometry checks with a fixture transport stub and does not
test CSP.

For isolated development use this module, `static/diagrams.js`, `static/diagrams.css`,
the shared contract files listed in [Architecture](../../docs/architecture.md),
`tests/diagram_fixture.json`, `tests/test_diagrams_unit.py` and `tests/test_diagrams.js`.
Standalone browser tests are in `tests/browser_smoke.py` and
`tests/browser_sequence.py`. Network transport and failure handling are outside
the local rendering port.
