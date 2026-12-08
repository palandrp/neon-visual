# NEON // Visual

Declarative visual tile contracts, validation, local asset registry and browser rendering. No Core, database, agent transport or application deployment dependency.

## Development

Python 3.13, Node.js 22+; no third-party runtime dependencies. Optional browser tests require Playwright and Chromium.

```sh
make test
make browser-test
python3 -m neon_visual.validate examples/devops.json
make preview
```

Open `http://127.0.0.1:8097/playground.html` for the read-only fixture gallery. The gallery renders bundled fixtures; it is not an editor or an upload endpoint. The renderer requires validated tiles.

The Python contract and browser renderer are in `neon_visual/` and `static/`. Run `make contracts` after changing a provider or pack; commit generated contracts and bundle. `make test` rejects stale generated artifacts. `EXTRACTION.json` records the Explain source commit and inventory. The full application document envelope, localization, revision history, catalog and MCP remain owned by Explain. See [authoring](docs/authoring.md) and [architecture](docs/architecture.md).

For asset provenance and individual brand restrictions see `neon_visual/visual_assets/NOTICE`. Expand the pinned Lucide pack with `./scripts/expand-assets.sh`, then `make contracts`. Do not add unreviewed graphics.

## Release policy

Keep `VERSION` and `neon_visual.__version__` in sync. Visual schema version 1 covers the tile contract, not the Explain document or database schema. Consumers pin an exact Visual commit or release. Explain v0.1.27 pins Visual v0.1.0; upgrading Visual requires separate consumer acceptance. Edit tile implementations in Visual, not in consumer copies. See [AGENTS.md](AGENTS.md#pre-delivery-review) for the mandatory pre-delivery review.

## Capabilities

VIS-001 adds `sequence` in v0.1.1. See the [contract](neon_visual/diagrams/CONTRACT.md#sequence-diagrams-vis-001-visual-011) and the TCP/OAuth EN/RU fixtures in the gallery. The existing `diagrams.js` and `diagrams.css` include the renderer and styles.

The [capability gap brief](docs/capability-gaps-tcp-oauth.md) also specifies packet headers, segmented ranges and chart annotations. These are not supported in v0.1.1.
