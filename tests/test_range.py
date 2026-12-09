"""Segmented range validation and localization invariants."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from neon_visual.schema import validate_tiles, ValidationError
from neon_visual.visual_composition import TILES, capabilities

ROOT = Path(__file__).resolve().parents[1]


def fixture(name='range_fixture'):
    return json.loads((ROOT / 'examples' / f'{name}.json').read_text(encoding='utf-8'))['tiles']


def structure(value):
    if isinstance(value, dict):
        return {k: structure(v) for k, v in value.items() if k not in ('title', 'label', 'detail', 'caption')}
    if isinstance(value, list):
        return [structure(v) for v in value]
    return value


class RangeTests(unittest.TestCase):
    def setUp(self):
        self.tcp, self.buffer = fixture()

    def test_fixtures_and_localization(self):
        en, ru = fixture(), fixture('range_fixture.ru')
        validate_tiles(en)
        validate_tiles(ru)
        self.assertEqual(structure(en), structure(ru))
        self.assertEqual(self.tcp['interval'], 'inclusive')
        self.assertEqual(self.tcp['continuation'], 'both')
        self.assertEqual([(s['start'], s['end'], s['tone']) for s in self.tcp['segments']],
                         [(1,1000,'green'), (1001,2000,'green'), (2001,3000,'amber'), (3001,4000,'neutral')])
        self.assertIn('ACK=3001', self.tcp['caption'])
        self.assertIn('rwnd=8192', self.tcp['caption'])
        self.assertEqual(self.buffer['interval'], 'half-open')

    def test_invalid_fixtures(self):
        cases = json.loads((ROOT/'tests/range_invalid.json').read_text(encoding='utf-8'))
        for case in cases:
            with self.subTest(case=case['name']):
                tile = deepcopy(self.tcp if case.get('fixture', 'tcp') == 'tcp' else self.buffer)
                parent = tile
                for key in case['path'][:-1]:
                    parent = parent[key]
                if case.get('remove'):
                    del parent[case['path'][-1]]
                else:
                    parent[case['path'][-1]] = case['value']
                with self.assertRaisesRegex(ValidationError, case['error']):
                    validate_tiles([tile])

    def test_conventions_and_bounds(self):
        tile = deepcopy(self.tcp)
        tile['domain'] = {'start': -10**12, 'end': 10**12}
        tile['segments'] = [dict(tile['segments'][0], id='first', start=-10**12, end=-10**12),
                            dict(tile['segments'][0], id='last', start=10**12, end=10**12)]
        validate_tiles([tile])
        tile['domain'] = {'start': 0, 'end': 0}
        tile['segments'] = [dict(tile['segments'][0], start=0, end=0)]
        validate_tiles([tile])
        tile['interval'] = 'half-open'
        tile['domain']['end'] = 24
        tile['segments'] = [dict(tile['segments'][0], id=f's-{i}', start=i, end=i+1) for i in range(24)]
        for continuation in ('none', 'before', 'after', 'both'):
            tile['continuation'] = continuation
            validate_tiles([tile])
        tile['segments'].append(dict(tile['segments'][0], id='extra', start=24, end=25))
        with self.assertRaisesRegex(ValidationError, 'expected array'):
            validate_tiles([tile])

    def test_gaps_and_order(self):
        tile = deepcopy(self.buffer)
        tile['domain'] = {'start': -512, 'end': 8192}
        validate_tiles([tile])
        tile['segments'].reverse()
        with self.assertRaisesRegex(ValidationError, 'ordered and non-overlapping'):
            validate_tiles([tile])

    def test_discovery_and_asset_port(self):
        self.assertIn('segmented-range', TILES.kinds)
        self.assertIn('segmented-range', capabilities()['diagrams']['automatic_layout'])
        tile = dict(self.tcp, icon='lucide:laptop')
        self.assertEqual(list(TILES.asset_references(tile)), ['lucide:laptop'])
        class Assets:
            def contains(self, asset_id):
                return asset_id == 'lucide:laptop'
        validate_tiles([tile], assets=Assets())
        tile['icon'] = 'lucide:absent'
        with self.assertRaisesRegex(ValidationError, 'Unknown visual asset'):
            validate_tiles([tile], assets=Assets())


if __name__ == '__main__':
    unittest.main()
