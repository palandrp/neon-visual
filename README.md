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

Open `http://127.0.0.1:8097/playground.html` for the read-only fixture gallery. A full interactive JSON editor is not part of this extraction. The renderer consumes validated tiles; the gallery uses bundled fixtures only.

The Python contract and browser renderer are in `neon_visual/` and `static/`. Run `make contracts` after changing a provider or pack; commit generated contracts and bundle. `make test` rejects stale generated artifacts. `EXTRACTION.json` records the Explain source commit and inventory. The full application document envelope, localization, revision history, catalog and MCP remain owned by Explain. See [authoring](docs/authoring.md) and [architecture](docs/architecture.md).

For asset provenance and individual brand restrictions see `neon_visual/visual_assets/NOTICE`. Expand the pinned Lucide pack with `./scripts/expand-assets.sh`, then `make contracts`. Do not add unreviewed graphics.

## Release policy

Visual has its own version (`VERSION` and `neon_visual.__version__`). Visual schema version 1 describes the current compatible tile family, not the Explain document version or its database schema. Consumers must pin an exact Visual release/commit; new capabilities are available only after consumer integration. During extraction Explain still owns its existing copy; after integration Visual becomes the sole source of tile implementations. No independent edits to both copies.

## Next capabilities

The [TCP/OAuth capability gap brief](docs/capability-gaps-tcp-oauth.md) is the initial development backlog, not a supported contract. Implement its generic primitives only after the extraction and consumer integration are accepted. No GitHub issue automation or agent write access is configured.
