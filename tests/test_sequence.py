"""VIS-001: native schema, semantics, registry and localization checks."""
import copy
import json
from pathlib import Path
import unittest

from neon_visual.schema import validate_tiles, ValidationError
from neon_visual.visual_composition import TILES, capabilities

ROOT = Path(__file__).resolve().parents[1]


def fixtures(name):
    return json.loads((ROOT / 'examples' / f'{name}.json').read_text(encoding='utf-8'))['tiles']


def structure(value):
    """Localized text is excluded; all other values and array order must agree."""
    if isinstance(value, dict):
        return {k: structure(v) for k, v in value.items() if k not in ('title', 'label', 'detail', 'caption')}
    if isinstance(value, list):
        return [structure(v) for v in value]
    return value


class SequenceTests(unittest.TestCase):
    def setUp(self):
        self.handshake = fixtures('sequence_tcp')[0]
        self.auth = fixtures('sequence_oauth')[0]

    def reject(self, tile, error):
        with self.assertRaisesRegex(ValidationError, error):
            validate_tiles([tile])

    def test_examples_and_localization(self):
        for name in ('sequence_tcp', 'sequence_oauth'):
            en, ru = fixtures(name), fixtures(name + '.ru')
            validate_tiles(en)
            validate_tiles(ru)
            self.assertEqual(structure(en), structure(ru))
        self.assertEqual([len(t['messages']) for t in fixtures('sequence_tcp')], [3, 7, 4, 4])
        self.assertEqual([len(t['messages']) for t in fixtures('sequence_oauth')], [12, 4, 2])
        self.assertEqual(sum(m['kind'] == 'action' for m in self.auth['messages']), 5)
        loss = fixtures('sequence_tcp')[1]['messages']
        self.assertEqual([m['id'] for m in loss if m.get('outcome') == 'lost'], ['lost'])
        self.assertEqual([m['label'] for m in loss if m['id'].startswith('dup-ack')], ['ACK=101'] * 2)
        self.assertIn('lucide:user', list(TILES.asset_references(self.auth)))

    def test_invalid_fixtures(self):
        for case in json.loads((ROOT / 'tests/sequence_invalid.json').read_text()):
            with self.subTest(case=case['name']):
                tile = copy.deepcopy(self.handshake)
                parent = tile
                for key in case['path'][:-1]:
                    parent = parent[key]
                key = case['path'][-1]
                if case.get('remove'):
                    del parent[key]
                else:
                    parent[key] = case['value']
                self.reject(tile, case['error'])

    def test_local_action_network_fields(self):
        for key, value in [('channel', 'direct'), ('outcome', 'lost'), ('to', 'as')]:
            tile = copy.deepcopy(self.auth)
            tile['messages'][0][key] = value
            self.reject(tile, 'local action must omit')

    def test_bounds_and_repeated_messages(self):
        tile = copy.deepcopy(self.handshake)
        tile['participants'] = [dict(tile['participants'][0], id=f'p-{i}') for i in range(6)]
        tile['messages'] = [dict(tile['messages'][0], id=f'm-{i}', **{'from':'p-0','to':'p-5'}) for i in range(24)]
        validate_tiles([tile])
        too_many = copy.deepcopy(tile)
        too_many['messages'].append(dict(tile['messages'][0], id='extra'))
        self.reject(too_many, 'expected array')
        too_many = copy.deepcopy(tile)
        too_many['participants'].append(dict(tile['participants'][0], id='extra'))
        self.reject(too_many, 'expected array')
        tile['messages'][0]['detail'] = 'a' * 361
        self.reject(tile, 'invalid length')

    def test_discovery_additive(self):
        expected = ('list','table','flow','levels','graph','cycle','loop','hierarchy','architecture',
                    'sequence','packet-header','segmented-range','chart','metric','gauge','formula')
        self.assertEqual(TILES.kinds, expected)
        caps = capabilities()
        self.assertEqual(caps['tile_types'], list(expected))
        self.assertIn('sequence', caps['diagrams']['automatic_layout'])
        self.assertEqual(caps['placements']['sequence participant'], 'icon')


if __name__ == '__main__':
    unittest.main()
