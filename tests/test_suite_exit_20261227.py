"""A one-test red fixture must fail the command in all tested interpreter modes."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class SuiteExitTests(unittest.TestCase):
    def test_a_failed_node_suite_returns_nonzero(self):
        source = Path(__file__).resolve().parents[1] / 'ops' / 'verify-20261227.py'
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            package = base / 'package'
            (package / 'ops').mkdir(parents=True)
            (package / 'tests').mkdir()
            runner = package / 'ops' / source.name
            shutil.copyfile(source, runner)
            (package / 'tests' / 'fixture.test.mjs').write_text(
                "import test from 'node:test';test('intentional fixture failure',()=>{throw Error('fixture');});\n",
                encoding='utf-8',
            )
            env = {**os.environ, 'S8_SUITE_EVIDENCE_ROOT': str(base / 'evidence')}
            env.pop('PYTHONOPTIMIZE', None)
            for label, flags in [('normal', []), ('optimized', ['-O']), ('optimized-two', ['-OO'])]:
                with self.subTest(label=label):
                    result = subprocess.run([sys.executable, '-B', *flags, str(runner), label,
                                             'http://127.0.0.1:1'], cwd=base, env=env,
                                            capture_output=True, timeout=30)
                    report = json.loads((base / 'evidence' / (label + '-results.json')).read_bytes())
                    self.assertEqual(report['counts']['fail'], 1)
                    self.assertNotEqual(report['exit'], 0)
                    self.assertNotEqual(result.returncode, 0, 'failed suite returned success')

    def test_clip_environment(self):
        source = Path(__file__).resolve().parents[1] / 'ops' / 'verify-20261227.py'
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            package = base / 'package'
            (package / 'ops').mkdir(parents=True)
            (package / 'tests').mkdir()
            runner = package / 'ops' / source.name
            shutil.copyfile(source, runner)
            (package / 'tests' / 'fixture.test.mjs').write_text(
                "import test from 'node:test';import assert from 'node:assert/strict';"
                "test('clip',()=>{assert.equal(process.env.CLIP_TOOL_URL,"
                "'http://127.0.0.1:1/tools/powerpoint-clip-captions/');"
                "assert.equal(process.env.CLIP_EVIDENCE_DIR,process.cwd()+'/clip-evidence');});\n",
                encoding='utf-8',
            )
            env = {**os.environ, 'S8_SUITE_EVIDENCE_ROOT': str(base / 'evidence')}
            result = subprocess.run([sys.executable, '-B', str(runner), 'fixture', 'http://127.0.0.1:1'],
                                    cwd=base, env=env, capture_output=True, timeout=30)
            log = (base / 'evidence' / 'fixture-full.log').read_text()
            self.assertEqual(result.returncode, 0, log)
