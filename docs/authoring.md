# Authoring

Use the capabilities and schema generated from the installed Visual release. `visual.schema.json` describes an array of 1–24 tiles (span 2–12). Use stable IDs, select primitives by semantics, preserve directional relationships, units, data provenance, and registered icon IDs. Keep text visible beside icons. Do not substitute unrelated logos. Never add raw markup, external images or executable code to tiles. See module CONTRACT.md files for detailed semantic constraints.

The DevOps and SRE examples retain the Explain envelope for reference; the sequence fixtures contain only gallery metadata and tiles. Visual validates only the `tiles` field. The consumer owns the rest of the schema, document size, language linkage and digest calculation. Use the exact consumer version for final validation/import. Inspect EN and RU renders before accepting material; the fixture gallery does not validate arbitrary uploads. Report unsupported visual semantics to the operator. Do not add undocumented fields or write to GitHub.

Use `sequence` for ordered messages and local actions. Use `graph` for connectivity. Preserve protocol parameters in `label` and `detail`; omit `channel` when unknown. See the [sequence contract](../neon_visual/diagrams/CONTRACT.md#sequence-diagrams-vis-001-visual-011). Allow internal horizontal scrolling on narrow tiles; do not reduce text size to fit.

Use `segmented-range` for numeric intervals. Declare the domain and endpoint convention; leave gaps unassigned and use continuation markers only for undisplayed material. See the [range contract](../neon_visual/diagrams/CONTRACT.md#segmented-ranges).
