"""Visual tile validation independent of the consumer's document envelope."""
from .json_contract import arr, check, ValidationError
from .visual_assets import registry
from .visual_composition import TILES

TILE = {'oneOf': TILES.variants}
SCHEMA = {'$schema': 'https://json-schema.org/draft/2020-12/schema', **arr(TILE, 1, 24)}


def validate_tiles(tiles, *, assets=None):
    check(tiles, SCHEMA)
    seen = set()
    checked_assets = set()
    provider = assets
    for tile in tiles:
        if tile['id'] in seen:
            raise ValidationError(f"duplicate tile id: {tile['id']}")
        seen.add(tile['id'])
        TILES.validate(tile)
        for ref in TILES.asset_references(tile):
            if ref in checked_assets:
                continue
            if provider is None:
                provider = registry()
            if not provider.contains(ref):
                raise ValidationError(f'Unknown visual asset: {ref}')
            checked_assets.add(ref)
    return tiles
