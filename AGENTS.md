# NEON Visual

- [API reference](docs/api.md)
- [Authoring](docs/authoring.md)
- [Capabilities](contracts/capabilities.json)
- [Tile schema](contracts/visual.schema.json)
- [Asset index](contracts/asset-index.json)
- [Examples](examples/)

Use the contracts from the consumer's pinned Visual release. Validate tiles with
`python3 -m neon_visual.validate FILE...`; the consumer validates the document
envelope. Use registered asset IDs and supported tile fields only.
