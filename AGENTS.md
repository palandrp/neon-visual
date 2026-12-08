# NEON Visual: agent interface

Read `docs/api.md`, `neon_visual/__init__.py`, `contracts/capabilities.json`, `contracts/visual.schema.json`, `docs/authoring.md` and relevant examples. Look up exact IDs in `contracts/asset-index.json`. Do not infer capabilities from HEAD when a consumer pins an older release. Use the consumer's own document envelope, limits and localization rules. Validate with `python3 -m neon_visual.validate FILE...` and then the consumer validator. JSON Schema alone does not enforce semantic geometry and asset references.

For unsupported visual semantics, report a minimal reusable capability gap with a source crop, semantic requirements, representative fixture and acceptance checks. Do not invent DSL fields or insert arbitrary SVG, scripts or URLs. The operator coordinates work between chats; do not open issues, push commits or request GitHub write permissions. New capabilities belong in the independent providers, not topic-specific renderer branches.

## Release metadata

Set the release version in `neon_visual.__version__` only. Consumers import
`version_info()` from the installed package; generated contracts are not runtime
version sources. Retain `API_VERSION` and `SCHEMA_VERSION` for compatible changes.
Run `make contracts` after changing release metadata, providers or asset packs;
commit generated artifacts and verify them with `make test`. Consumers verify
integration separately before changing their dependency pin. Maintain asset
provenance and restrictions in `neon_visual/visual_assets/NOTICE`. Use
`./scripts/expand-assets.sh` to expand the pinned pack; do not add unreviewed artwork.

## Documentation boundaries

Keep README limited to the project purpose, documentation links and essential
entry-point commands. Do not add capability inventories, release-by-release
changes, internal task IDs, implementation reports or backlog items to README.
Document supported behavior and public interfaces in the API reference, provider
contracts and generated capabilities. Keep normative documentation descriptive
of the supported contract, not the sequence in which it was implemented. Record
change history in Git; keep planning material separate from consumer documentation.

## Pre-delivery review

Before delivering any patch, read the final diff, including generated text,
fixtures, comments, documentation and user-facing messages. This editorial
review (ЗКЧГ) is required for every patch, including fixes and review rounds.

- Use direct engineering language. Remove filler, promotional adjectives,
  repeated conclusions and claims that add no technical information.
- State contracts, limits, commands, failure conditions and ownership precisely.
  Keep terminology consistent with the implementation.
- Check examples against the contract; preserve protocol values, provenance and
  localization semantics. Remove obsolete instructions and unsupported claims.
- Report actual test results and untested paths separately. Do not turn an
  isolated test into a claim of full integration acceptance.
- Check documentation placement against the documentation boundaries.
- Keep necessary technical detail. Do not change identifiers or behavior merely
  for style. Write engineering documentation in English.

Correct findings before generating the patch. Check the final patch against the
clean baseline and report whether the editorial review was completed.
