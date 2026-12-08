"""VIS-002 packet header contract and localization invariants."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from neon_visual.schema import validate_tiles, ValidationError
from neon_visual.visual_composition import TILES, capabilities

ROOT = Path(__file__).resolve().parents[1]


def fixture(name='packet_fixture'):
    return json.loads((ROOT / 'examples' / f'{name}.json').read_text(encoding='utf-8'))['tiles']


def structure(value):
    if isinstance(value, dict):
        return {k: structure(v) for k, v in value.items()
                if k not in ('title', 'label', 'short_label', 'detail', 'caption')}
    if isinstance(value, list):
        return [structure(v) for v in value]
    return value


class PacketTests(unittest.TestCase):
    def setUp(self):
        self.tcp, self.udp = fixture()

    def test_fixtures_and_localization(self):
        en, ru = fixture(), fixture('packet_fixture.ru')
        validate_tiles(en)
        validate_tiles(ru)
        self.assertEqual(structure(en), structure(ru))
        self.assertEqual([[f['bits'] for f in row] for row in self.tcp['rows']],
                         [[16, 16], [32], [32], [4, 3, 9, 16], [16, 16]])
        self.assertEqual(self.tcp['row_bits'] * len(self.tcp['rows']) // 8, 20)
        self.assertEqual([self.tcp['tail'][k] for k in ('min_bytes', 'max_bytes', 'step_bytes')], [0, 40, 4])
        self.assertNotIn('tail', self.udp)
        self.assertEqual(self.udp['row_bits'] * len(self.udp['rows']) // 8, 8)

    def test_invalid_fixtures(self):
        for case in json.loads((ROOT / 'tests/packet_invalid.json').read_text()):
            with self.subTest(case=case['name']):
                tile = deepcopy(self.tcp)
                parent = tile
                for key in case['path'][:-1]:
                    parent = parent[key]
                key = case['path'][-1]
                if case.get('remove'):
                    del parent[key]
                else:
                    parent[key] = case['value']
                with self.assertRaisesRegex(ValidationError, case['error']):
                    validate_tiles([tile])

    def test_generic_bounds(self):
        def field(i, bits):
            return {'id': f'f-{i}', 'bits': bits, 'label': 'A', 'tone': 'neutral'}
        tile = dict(self.udp, row_bits=8, rows=[[field(i, 1) for i in range(8)]])
        validate_tiles([tile])
        tile['row_bits'] = 64
        tile['rows'] = [[field(i * 16 + j, 4) for j in range(16)] for i in range(6)]
        validate_tiles([tile])
        tile['rows'].append([field(96, 1), field(97, 1), field(98, 62)])
        validate_tiles([tile])
        tile['tail'] = dict(self.tcp['tail'], id='extra')
        with self.assertRaisesRegex(ValidationError, 'at most 99'):
            validate_tiles([tile])
        tile = dict(self.udp, row_bits=64, rows=[[field(i, 64)] for i in range(16)])
        validate_tiles([tile])
        tile['rows'].append([field(16, 64)])
        with self.assertRaisesRegex(ValidationError, 'expected array'):
            validate_tiles([tile])

    def test_tail_steps(self):
        tile = deepcopy(self.tcp)
        tile['tail'].update(min_bytes=1, max_bytes=5, step_bytes=2)
        validate_tiles([tile])
        tile['tail'].update(min_bytes=0, max_bytes=4096, step_bytes=4096)
        validate_tiles([tile])

    def test_discovery_and_assets(self):
        self.assertIn('packet-header', TILES.kinds)
        self.assertIn('packet-header', capabilities()['diagrams']['automatic_layout'])
        tile = dict(self.tcp, icon='lucide:package')
        self.assertEqual(list(TILES.asset_references(tile)), ['lucide:package'])
        # Use the registry port explicitly; the tile module must not fetch artwork.
        class Assets:
            def contains(self, asset_id):
                return asset_id == 'lucide:package'
        validate_tiles([tile], assets=Assets())
        with self.assertRaisesRegex(ValidationError, 'Unknown visual asset'):
            validate_tiles([dict(tile, icon='unknown:asset')], assets=Assets())
