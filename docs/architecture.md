# Boundaries

`schema` composes visual tile validation, including cross-tile IDs and asset references. `tile_contract` defines the dispatch port; basic, diagrams and charts own their variants and semantic checks. `visual_assets` owns the build-time SVG allowlist, registry and metadata. The browser renderer composes the corresponding engines and exports `NEONVisual.renderTile(tile, index)` and `NEONVisual.kinds`. Supply validated data; this is not an authorization or sanitization boundary for arbitrary objects. All text is escaped. Tile styling is in `static/tiles.css`; consumers supply theme tokens and surrounding layout. The gallery is a local read-only fixture harness.

No dependency on Explain, Core, SQLite, Docker or MCP. Explain retains the document envelope, provenance and localization rules, catalog, storage, authentication, application layout, chat and display selection. A future integration release will consume the extracted library through a pinned Git submodule and remove the original copies. This bootstrap release changes no running consumer.

Future asset acquisition and generated illustrations remain outside the trusted rendering boundary. The renderer accepts only locally registered resources. Preserve immutable asset references and license metadata. External acquisition, persistent assets and procedural graphics require separate design and security review.
