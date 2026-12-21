"""Adaptive geometry uses measured alternatives from the same document."""
import unittest
from adaptive_formation_report import prepare, compare, probe_widths


def row(viewport=(1920,1080), width=100, height=20, scroll=0):
    return dict(fixture='sample',sha256='same',viewport=list(viewport),
                sheet_width_px=316,available_height_px=200,height_px=200,
                focal_index=1,scroll_px=scroll,tiles=[
                    dict(x=0,y=90,w=width,h=height,title='Intro',kind='list',overflow=scroll),
                    dict(x=108,y=0,w=100,h=200,title='Focus',kind='cycle',overflow=0),
                    dict(x=216,y=90,w=width,h=height,title='End',kind='list',overflow=0)])


class AdaptiveFormationReportTests(unittest.TestCase):
    def test_desktop_variants(self):
        _,work = prepare([row(),row((2048,1152),50,40),row((2560,1440),50,40),
                          row((3840,2160),60,35,scroll=1),row((800,1280),30,60)])
        r, = work
        self.assertEqual(r['items'][0]['variants'],[dict(w=50,h=40,source_viewport=[2048,1152])])
        self.assertEqual(r['items'][1]['variants'],[])
        self.assertEqual(r['focalIndex'],1)
        self.assertFalse(r['allowTradeoff'])

    def test_identity_and_overflow(self):
        changed = row((2048,1152)); changed['sha256'] = 'changed'
        with self.assertRaisesRegex(ValueError,'inconsistent document'):
            prepare([row(),changed])
        with self.assertRaisesRegex(ValueError,'scroll-free'):
            prepare([row(scroll=1)])
        with self.assertRaisesRegex(ValueError,'Invalid target aspect'):
            prepare([row()],target_aspect=0)

    def test_probe_widths(self):
        widths, = probe_widths([dict(w=400,h=200)])
        self.assertEqual(widths,[260,320,360,400,460,520,600])

    def test_report_comparison(self):
        _,work = prepare([row(),row((2048,1152),50,40)],target_aspect=1)
        result, = compare(work)
        self.assertEqual(result['fixed_plan']['focalIndex'],result['adaptive_plan']['focalIndex'])
        self.assertLessEqual(result['adaptive']['boxArea'],result['fixed']['boxArea']+1e-7)
        self.assertLessEqual(result['adaptive']['cost'],result['fixed']['cost']+1e-7)
        self.assertGreaterEqual(result['adaptive']['hullUtilization'],result['fixed']['hullUtilization']-1e-7)
        self.assertEqual(result['items'][0]['variants'][0]['source_viewport'],[2048,1152])

    def test_no_alternatives(self):
        _,work = prepare([row()])
        result, = compare(work)
        self.assertEqual(result['adaptive_plan'],result['fixed_plan'])
        self.assertEqual(result['adaptive'],result['fixed'])
