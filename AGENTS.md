# NEON Visual: agent interface

Read `VERSION`, `contracts/capabilities.json`, `contracts/visual.schema.json`, `docs/authoring.md` and relevant examples. Look up exact IDs in `contracts/asset-index.json`. Do not infer capabilities from HEAD when a consumer pins an older release. Use the consumer's own document envelope, limits and localization rules. Validate with `python3 -m neon_visual.validate FILE...` and then the consumer validator. JSON Schema alone does not enforce semantic geometry and asset references.

For unsupported visual semantics, report a minimal reusable capability gap with a source crop, semantic requirements, representative fixture and acceptance checks. Do not invent DSL fields or insert arbitrary SVG, scripts or URLs. The operator coordinates work between chats; do not open issues, push commits or request GitHub write permissions. New capabilities belong in the independent providers, not topic-specific renderer branches.
