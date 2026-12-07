import json
import unittest
from pathlib import Path
from neon_visual import __version__
from neon_visual.schema import validate_tiles, ValidationError
from neon_visual.visual_assets import registry

ROOT = Path(__file__).resolve().parents[1]


class ContractTests(unittest.TestCase):
    def test_examples(self):
        for path in (ROOT/'examples').glob('*.json'):
            with self.subTest(path=path.name):
                validate_tiles(json.loads(path.read_text())['tiles'])

    def test_reject_unknown_duplicate_and_invalid_assets(self):
        tile = json.loads((ROOT/'examples/devops.json').read_text())['tiles'][0]
        for tiles in ([tile,tile], [dict(tile, bogus=True)], [dict(tile,icon='unknown:no-such-asset')]):
            with self.assertRaises(ValidationError):
                validate_tiles(tiles)

    def test_version_and_asset_index(self):
        self.assertEqual((ROOT/'VERSION').read_text().strip(), __version__)
        rows = json.loads((ROOT/'contracts/asset-index.json').read_text())
        self.assertEqual(len(rows), registry().search()['total'])
        self.assertTrue(all('body' not in item for item in rows))

    def test_localized_visual_structure(self):
        for name in ('devops','sre'):
            source = json.loads((ROOT/f'examples/{name}.json').read_text())
            local = json.loads((ROOT/f'examples/{name}.ru.json').read_text())
            self.assertEqual([(t['id'],t['type'],t['span']) for t in source['tiles']],
                             [(t['id'],t['type'],t['span']) for t in local['tiles']])
