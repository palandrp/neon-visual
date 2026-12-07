"""Retain SVG and import security regression checks in the new owner."""
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from neon_visual.visual_assets.build import sanitize
from neon_visual.visual_assets.local import LocalRegistry, MANIFEST
from neon_visual.visual_assets.import_lucide import merge


class AssetSecurityTests(unittest.TestCase):
    def test_svg_resource_limits(self):
        self.assertIn('M0 0',sanitize('<path d="M0 0L1e2 2"/>'))
        for body in ('<path d="M0 0L1e999 2"/>','<circle cx="1000001" cy="1" r="1"/>',
                     '<path d="M0 0"/>'*257,'<path d="M0 0"','<path d="M0 0" stroke="url(https://example.org)"/>'):
            with self.assertRaises(ValueError): sanitize(body)

    def test_manifest_limits_and_symlinks(self):
        row=json.loads(MANIFEST.read_text())[0]
        with TemporaryDirectory() as tmp:
            p=Path(tmp);manifest=p/'manifest.json'
            manifest.write_text('[{"id":"a","id":"b"}]')
            with self.assertRaises(ValueError): LocalRegistry(manifest)
            manifest.write_text(json.dumps([dict(row,tags=['x']*129)]))
            with self.assertRaises(ValueError): LocalRegistry(manifest)
            (p/'icons').mkdir();(p/'LICENSE').write_text('test')
            target=p/'source.svg';target.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0"/></svg>')
            (p/'icons/demo.svg').symlink_to(target);(p/'icons/demo.json').write_text('{}')
            with self.assertRaises(ValueError): merge(p,'1.2.3',[])
