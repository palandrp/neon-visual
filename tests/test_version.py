"""Runtime metadata and generated contract consistency."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

import neon_visual

ROOT = Path(__file__).resolve().parents[1]


class VersionTests(unittest.TestCase):
    def test_metadata(self):
        info = neon_visual.version_info()
        self.assertEqual(info, {
            'visual_version': neon_visual.__version__,
            'visual_api': neon_visual.API_VERSION,
            'visual_schema_version': neon_visual.SCHEMA_VERSION,
        })
        self.assertRegex(info['visual_version'], r'^\d+\.\d+\.\d+$')
        self.assertIs(type(info['visual_api']), int)
        self.assertIs(type(info['visual_schema_version']), int)
        info['visual_version'] = 'changed'
        self.assertEqual(neon_visual.version_info()['visual_version'], neon_visual.__version__)

    def test_package_without_checkout(self):
        with tempfile.TemporaryDirectory() as directory:
            package = Path(directory) / 'neon_visual'
            package.mkdir()
            shutil.copy2(neon_visual.__file__, package / '__init__.py')
            result = subprocess.check_output([
                sys.executable, '-I', '-c',
                'import sys,json; sys.path.insert(0,sys.argv[1]); '
                'from neon_visual import version_info; print(json.dumps(version_info()))',
                directory,
            ], cwd=directory, text=True)
            self.assertEqual(json.loads(result), neon_visual.version_info())

    def test_generated_metadata(self):
        info = neon_visual.version_info()
        compat = json.loads((ROOT / 'contracts/compatibility.json').read_text())
        caps = json.loads((ROOT / 'contracts/capabilities.json').read_text())
        self.assertEqual({key: compat[key] for key in info}, info)
        self.assertEqual(caps['visual_version'], info['visual_version'])
        self.assertEqual(caps['visual_api'], info['visual_api'])
        self.assertEqual(caps['schema_version'], info['visual_schema_version'])
        self.assertFalse((ROOT / 'VERSION').exists())
