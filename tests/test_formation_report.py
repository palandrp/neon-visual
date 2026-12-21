"""Formation comparison uses one geometry reference per document."""
import math
import unittest
from formation_report import compare, requests


def row(width=1920, height=1080):
    return dict(fixture='sample', sha256='same', viewport=[width,height],
                sheet_width_px=600, available_height_px=480, height_px=300,
                focal_index=1, scroll_px=0, tiles=[
                    dict(x=0,y=0,w=200,h=100,title='Intro',kind='list'),
                    dict(x=208,y=0,w=392,h=300,title='Focus',kind='cycle'),
                    dict(x=0,y=108,w=200,h=192,title='End',kind='list')])


class FormationReportTests(unittest.TestCase):
    def test_reference_and_targets(self):
        result, = compare([row(),row(3840,2160)],focal={'sample':0})
        self.assertEqual(result['focal_index'],0)
        self.assertEqual(len(result['fits']),2)
        self.assertTrue(all(t['source']=='measured' for t in result['fits']))
        self.assertEqual(result['formation_plan']['placements'][0]['w'],200)
        self.assertEqual(result['baseline_plan']['width'],600)

    def test_reject_mismatch(self):
        changed = row(3840,2160); changed['sha256']='different'
        with self.assertRaisesRegex(ValueError,'inconsistent document'):
            list(requests([row(),changed],1920,8,1,1,{}))
        bad = row(); bad['scroll_px']=10
        with self.assertRaisesRegex(ValueError,'scroll-free'):
            list(requests([bad],1920,8,1,1,{}))

    def test_legacy_report(self):
        legacy = row(); del legacy['sheet_width_px'],legacy['available_height_px']
        result, = compare([legacy])
        self.assertEqual(result['fits'][0]['source'],'estimated')
        self.assertEqual(result['fits'][0]['width'],600)

    def test_target_aspect(self):
        result, = compare([row()], target_aspect=2)
        plan = result['formation_plan']
        self.assertAlmostEqual(result['formation']['aspect'],
                               abs(math.log(plan['width']/plan['height']/2)))
        self.assertIn('legacyCost', result['baseline'])
        self.assertIn('hullUtilization', result['formation'])
        with self.assertRaisesRegex(ValueError, 'Invalid target aspect'):
            compare([row()], target_aspect=0)

    def test_group_compaction_ablation(self):
        initial, = compare([row()], group_compaction=False)
        refined, = compare([row()])
        self.assertEqual(initial['baseline'], refined['baseline'])
        self.assertEqual(initial['focal_index'], refined['focal_index'])
        self.assertLessEqual(refined['formation']['emptyRatio'],
                             initial['formation']['emptyRatio'] + 1e-7)

    def test_multi_state_ablation(self):
        greedy, = compare([row()], multi_state=False)
        searched, = compare([row()])
        self.assertEqual(greedy['baseline'], searched['baseline'])
        self.assertEqual(greedy['focal_index'], searched['focal_index'])
        for key in ('emptyRatio', 'cost', 'voidRatio', 'largestVoid'):
            self.assertLessEqual(searched['formation'][key], greedy['formation'][key] + 1e-7)
        self.assertGreaterEqual(searched['formation']['hullUtilization'] + 1e-7,
                                greedy['formation']['hullUtilization'])
        initial, = compare([row()], group_compaction=False, multi_state=False)
        bypass, = compare([row()], group_compaction=False)
        self.assertEqual(initial['formation_plan'], bypass['formation_plan'])
