# NEON // Explain — visual DSL extension handoff

Baseline: `palandrp/neon-explain`, version 0.1.25. Context: TCP atlas R2 (`tcp-reliable-data-transmission`) and OAuth atlas R4 (`oauth-2-authorization-atlas`). Existing JSON documents are valid fallbacks, not visually equivalent replacements for their source diagrams. This is an implementation brief, not an implemented change or an importable DSL document.

## Goal

Implement reusable declarative primitives that preserve the source's spatial and temporal semantics. Do not add TCP- or OAuth-specific renderer branches, arbitrary SVG/HTML/CSS/JS, external images, or agent-controlled markup. Keep old documents valid. Extend the server validation, provider dispatch, capabilities/MCP discovery, browser rendering and tests together. Use existing tone and asset registries. Keep implementation modular; renderer owns geometry. Follow the project's patch-only delivery convention for code updates.

## 1. Sequence diagrams — P0

Proposed tile type: `sequence`. Stable participant IDs, localized participant labels, optional registered icons, ordered message records (`from`, `to`, `label`, `tone`, semantic outcome such as delivered/lost, optional detail), optional caption and terminal status. Repeated messages between the same participants are valid and order is meaningful. Render lifelines, horizontal arrows, labels above arrows, optional step numbers, loss as a partial red arrow with cross (not delivery), and a terminal status band. Support a bounded number of participants/messages sufficient for OAuth's 4 participants and 11 steps; support local participant actions without a fake network arrow. Distinguish front-channel and direct communication semantically, not by hardcoded protocol names.

TCP acceptance cases:
- `handshake`: client -> server SYN (Seq=x); server -> client SYN+ACK (Seq=y, Ack=x+1); client -> server ACK (Ack=y+1); ESTABLISHED. Preserve the active/passive opening and ISN explanations.
- `loss-example`: sender -> receiver Seq=1, Len=100; Seq=101, Len=100 lost; Seq=201, Len=100 out of order; two ACK=101 arrows in the original; retransmission Seq=101, Len=100; ACK=301. Caption: the original's two duplicate ACKs do not establish the usual three-duplicate-ACK fast retransmit trigger. Do not invent a trigger or erase the missing ACK issue.
- Data transfer in `window-example`: Seq=1, Len=1000; Seq=1001, Len=1000; Seq=2001, Len=1000 (omission marker as in source if desired); return ACK=3001, rwnd=8192. Keep the earlier sender-window snapshot distinct from the later cumulative ACK.
- `close`: FIN ->, ACK <-, FIN <-, ACK ->; preserve TIME-WAIT / 2 x MSL note.
- OAuth: complete Authorization Code + PKCE flow, Client Credentials and Refresh Token interactions. Preserve parameter labels and per-step details; local PKCE generation and validation must not masquerade as requests.

## 2. Packet header diagrams — P0

Proposed tile type: `packet-header`. Ordered rows of bit fields with stable IDs, bit lengths, labels, optional detail and tone; a row width (32 bits here); variable-length options explicitly represented and labeled rather than rendered as a fixed-length field. Draw a bit ruler, proportionally sized rectangles and full-width rows. Validate row totals, positive lengths, bounds, duplicate IDs and variable-length constraints. Narrow field labels may use compact labels and an adjacent accessible legend; do not change field widths to fit text.

TCP `header` acceptance fixture, faithfully preserving the source layout (historical NS convention):
- row 1: Source Port 16 | Destination Port 16
- row 2: Sequence Number 32
- row 3: Acknowledgment Number 32
- row 4: Data Offset 4 | Reserved 3 | Flags 9 | Window Size 16
- row 5: Checksum 16 | Urgent Pointer 16
- variable tail: Options 0–40 bytes including padding; MSS, Window Scale, SACK Permitted, Timestamps.
- Fixed header 20 bytes; max header 60 bytes. The source uses historical 9-flag/3-reserved layout; keep this explicit rather than silently claiming it is the only current layout. Preserve field meanings already present in R2 via labels, details or accessible legend.

## 3. Segmented range diagrams — P0

Proposed tile type: `segmented-range`. Ordered segments with stable IDs, numerical endpoints and explicit interval convention, localized labels, semantic status/tone, optional legend and continuation markers. Proportional geometry where ranges are numeric; ellipses are not numeric segments. Validate interval order, non-overlap, bounds and positive sizes. Renderer may use a responsive compact legend; no false graph edges.

TCP sender-window fixture: 1–1000 and 1001–2000 acknowledged (green); 2001–3000 sent/in flight (amber); 3001–4000 eligible to send (neutral); ellipses on both sides. Inclusive byte ranges. Distinguish this earlier snapshot from later ACK=3001. Preserve rwnd=8192 in the sequence fixture; do not imply the four displayed ranges are the entire advertised window.

## 4. Line chart phase regions and event annotations — P0

Extend existing `chart` type without changing old fields: optional labeled x-axis/y-axis captions, ordered background regions keyed to existing category IDs/indices (explicit boundary semantics), optional event markers anchored to x or (x,y), semantic tone. Validate region bounds, ordering, labels, marker coordinates, finite values and supported chart types. Do not use horizontal thresholds as a substitute for phase shading. Render backgrounds behind grid/series, readable captions, distinguishable borders or labels, and accessible textual descriptions. Keep data table and provenance.

TCP `cwnd` fixture: retain illustrative series and data_kind; source curve and phase boundaries are approximate, not measured values. X axis RTT; Y axis cwnd (MSS). Slow start (amber), Congestion avoidance (green), Fast recovery (red/pink); approximate transition near RTT 4–5 and loss/recovery near RTT 12. Use explicit note that zero origin is schematic. Review sampled values against original crop: R2's point at RTT 12/13 may need adjustment; any numerical change must be reported. Do not add measured claims or invented samples.

## Integration and quality gates

- Inspect current `neon_explain/visual_composition.py`, `tile_contract.py`, `schema.py`, diagram/chart contracts, `static/renderer.js`, `static/diagrams.js`, `static/charts.js`, corresponding CSS, and capability discovery. Choose module placement according to existing architecture; don't couple diagram modules to catalog/storage or agent transport.
- Keep schema_version=1 if backward-compatible according to repository policy; introduce new capabilities/version only as required by actual implementation. Proposed field/type names above are not yet registered and may be revised by the developer.
- Add positive/negative contract fixtures, localization invariants, unknown fields rejection, malicious text escaping, bounds checks, deterministic layout, asset references and compatibility tests. Test repeated messages, lost messages, bit-width totals, invalid ranges, invalid regions/markers. No hardcoded TCP/OAuth data in rendering code.
- Run native Python 3.13 validators and existing JS/browser tests. Inspect real EN/RU renders at 1920x1080, 2048x1152, 2560x1440 and 4K, recording the actual scale. No clipping or hidden content. Respect meaningful geometry and readable text; don't force one viewport by shrinking typography indiscriminately. Prefer existing 4-row TCP and 5-row OAuth arrangement if viable, but allow justified reflow.
- Acceptance requires native diagrams in the actual application, not DIL sketches, mockups, screenshots of images or lists that merely reproduce the facts.
- Once the new capabilities are released and available to the conversion agent, rebuild TCP using the stable document ID, split `window-example` into sequence + range tiles if needed (within 24 tiles), retain the remaining material, and rebuild OAuth using the sequence primitive. Preserve EN/RU structural equivalence, recalculate source digests and use `--upgrade-from` with exact prior digests. Confirm no loss of source content and test imports with revision history. Do not publish speculative JSON before the native contracts exist.
