"""Line annotation validation, compatibility and localization invariants."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from neon_visual.schema import validate_tiles, ValidationError
from neon_visual.charts import capabilities

ROOT = Path(__file__).resolve().parents[1]


def fixture(suffix=''):
    return json.loads((ROOT / f'examples/chart_annotations{suffix}.json').read_text())['tiles']


class ChartAnnotationTests(unittest.TestCase):
    def setUp(self):
        self.tile = fixture()[0]

    def check(self, change):
        tile = deepcopy(self.tile)
        change(tile)
        with self.assertRaises(ValidationError):
            validate_tiles([tile])

    def test_examples_and_localization(self):
        en, ru = fixture(), fixture('.ru')
        validate_tiles(en)
        validate_tiles(ru)
        for a, b in zip(en, ru):
            for key in ('id', 'type', 'chart_type', 'unit', 'data_kind', 'source', 'span', 'tone', 'labels', 'series'):
                self.assertEqual(a[key], b[key])
            for key in ('regions', 'events'):
                strip = lambda items: [{k: v for k, v in item.items() if k not in ('label', 'detail')} for item in items]
                self.assertEqual(strip(a[key]), strip(b[key]))
        self.assertEqual(en[0]['series'][0]['values'], [0, 1.5, 3.5, 7.5, 13, 14, 15, 16, 17, 18, 19, 20, 11, 8, 9, 10, 11])

    def test_optional_fields_and_existing_charts(self):
        tile = deepcopy(self.tile)
        for key in ('x_axis', 'y_axis', 'regions', 'events'):
            tile.pop(key)
        validate_tiles([tile])
        for key in ('x_axis', 'y_axis', 'regions', 'events'):
            validate_tiles([{**tile, key: self.tile[key]}])
        self.assertIn('line', capabilities()['chart_types'])

    def test_invalid_regions(self):
        for changes in ({'start_index': 4}, {'end_index': 0}, {'start_index': -1},
                        {'end_index': 17}, {'start_index': True}, {'label': ' '},
                        {'detail': ' '}, {'tone': 'orange'}, {'bogus': 1}):
            with self.subTest(changes=changes):
                self.check(lambda t: t['regions'][0].update(changes))
        self.check(lambda t: t['regions'][1].update(start_index=3))
        self.check(lambda t: t['regions'].reverse())
        self.check(lambda t: t['regions'][1].update(id=t['regions'][0]['id']))
        self.check(lambda t: t.update(regions=[]))
        self.check(lambda t: t.update(regions=t['regions']*3))

    def test_invalid_events(self):
        for changes in ({'index': -1}, {'index': 17}, {'index': 1.5}, {'series_index': 1},
                        {'series_index': -1}, {'series_index': True}, {'label': ' '},
                        {'detail': ' '}, {'id': 'slow-start'}, {'bogus': 1}):
            with self.subTest(changes=changes):
                self.check(lambda t: t['events'][0].update(changes))
        self.check(lambda t: t.update(events=[]))
        self.check(lambda t: t.update(events=t['events']*7))
        self.check(lambda t: t['events'].append(deepcopy(t['events'][0])))

    def test_limits_and_chart_types(self):
        self.check(lambda t: t.update(x_axis=' '))
        self.check(lambda t: t.update(y_axis='a'*65))
        for kind in ('bar', 'heatmap', 'donut', 'histogram'):
            with self.subTest(kind=kind):
                self.check(lambda t: t.update(chart_type=kind))
        # Valid shared endpoints, gaps and simultaneous events.
        tile = deepcopy(fixture()[1])
        tile['regions'].append(dict(id='after', label='After', tone='green', start_index=5, end_index=6))
        validate_tiles([tile])


if __name__ == '__main__':
    unittest.main()
