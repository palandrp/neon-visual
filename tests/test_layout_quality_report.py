import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from neon_visual.schema import validate_tiles
from layout_quality_report import cavities, compare, composition_corpus, external_documents, metrics, summarize


def tile(x, y, w, h, kind='list', text='', overflow=0):
    return dict(x=x, y=y, w=w, h=h, kind=kind, text=text, title=text, svg=[], overflow=overflow)


class LayoutQualityTests(unittest.TestCase):
    def test_composition_corpus(self):
        corpus = composition_corpus()
        expected = {'devops':16,'oauth':17,'sre':20,'tcp':19}
        required = {name+suffix for name in expected for suffix in ('','.ru')}
        self.assertTrue(required.issubset(corpus), sorted(required-set(corpus)))
        for name, raw in corpus.items():
            with self.subTest(fixture=name):
                validate_tiles(json.loads(raw)['tiles'])
        for name, count in expected.items():
            en, ru = (json.loads(corpus[name+suffix]) for suffix in ('','.ru'))
            self.assertEqual(len(en['tiles']),count)
            self.assertEqual([(t['id'],t['type']) for t in en['tiles']],
                             [(t['id'],t['type']) for t in ru['tiles']])
        with TemporaryDirectory() as root:
            with self.assertRaisesRegex(ValueError,'corpus is empty'):
                composition_corpus(Path(root))

    def test_external_documents(self):
        with TemporaryDirectory() as root:
            path = Path(root)/'example.json'
            raw = b'{"tiles":[{"id":"a"}]}\n'
            path.write_bytes(raw)
            self.assertEqual(external_documents([path]), {'example':raw})
            with self.assertRaisesRegex(ValueError,'Duplicate document'):
                external_documents([path,path])
            path.write_text('{"tiles":[]}')
            with self.assertRaisesRegex(ValueError,'1–24 tiles'):
                external_documents([path])

    def test_content_slack(self):
        tiles = [dict(tile(0,0,100,50),content_slack_px2=2500)]
        row = metrics(dict(width=100,height=50,columns=1,tiles=tiles),tiles,(0,0))
        self.assertEqual(row['empty_ratio'],0)
        self.assertEqual(row['content_slack_ratio'],.5)
        self.assertEqual(row['effective_empty_ratio'],.5)

    def test_enclosed_area(self):
        ring = [tile(0,0,600,40), tile(0,47,194,60),
                tile(406,47,194,60), tile(0,114,600,40)]
        area, largest = cavities(ring,600,154,7,7)
        self.assertGreater(area, 0)
        self.assertEqual(area, largest)
        ring[2]['x'] = 201
        self.assertEqual(cavities(ring,600,154,7,7), (0,0))

    def test_gutters_are_not_holes(self):
        rows = [tile(0,0,600,40), tile(0,47,600,50)]
        self.assertEqual(cavities(rows,600,97,7,7), (0,0))

    def test_geometry_and_content(self):
        tiles = [tile(0,0,100,50,text='Intro'), tile(107,0,100,60,'cycle','Focus')]
        snapshot = dict(width=207,height=60,columns=2,tiles=tiles)
        row = metrics(snapshot,tiles,(7,7))
        self.assertEqual(row['focal_index'],1)
        self.assertEqual(row['scroll_px'],0)
        self.assertEqual(row['reading_inversions'],0)
        changed = [dict(t) for t in tiles]
        changed[1]['text'] = 'Lost'
        with self.assertRaisesRegex(AssertionError,'changed content'):
            metrics(dict(snapshot,tiles=changed),tiles,(7,7))
        changed[1]['text'] = 'Focus'
        changed[1]['svg'] = ['<svg/>']
        with self.assertRaisesRegex(AssertionError,'changed SVG'):
            metrics(dict(snapshot,tiles=changed),tiles,(7,7))
        changed[1]['svg'] = []
        changed[1]['x'] = 90
        with self.assertRaisesRegex(AssertionError,'overlap'):
            metrics(dict(snapshot,tiles=changed),tiles,(7,7))

    def test_compare_tracks_per_tile_scroll(self):
        tiles = [tile(0,0,100,50,text='A'),tile(107,0,100,50,text='B',overflow=8)]
        snapshot = dict(width=207,height=50,columns=2,tiles=tiles)
        header = dict(fixture='sample',viewport=[207,50],sha256='fixed',sync_ms=4,settle_ms=20)
        old = dict(header,**metrics(snapshot,tiles,(7,7)))
        new_tiles = [dict(tiles[0],overflow=8),dict(tiles[1],overflow=0)]
        new = dict(header,**metrics(dict(snapshot,tiles=new_tiles),tiles,(7,7)))
        delta = compare([old],[new])
        self.assertEqual(delta[0]['scroll_px'],0)
        self.assertEqual(len(delta[0]['scroll_changes']),2)
        self.assertEqual(summarize(delta)['scroll_px']['unchanged'],1)
        with self.assertRaisesRegex(AssertionError,'fixture corpus changed'):
            compare([old],[dict(new,sha256='different')])
