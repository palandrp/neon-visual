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
