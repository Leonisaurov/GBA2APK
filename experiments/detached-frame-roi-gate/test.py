#!/usr/bin/env python3
import json
from pathlib import Path
import tempfile
import subprocess
import sys
import unittest

from verify import HEADER, W, H, READY, check


class Gate(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.args = dict(plan=root/"plan.json", positive_log=root/"positive.txt", control_log=root/"control.txt")
        self.args["plan"].write_text(json.dumps(dict(frame=2, anchors=[
            dict(name="cursor", box=[11, 12, 2, 2], min_delta=1),
            dict(name="fixed", box=[0, 0, 2, 2], min_delta=0),
        ])))
        self.log = READY + "\nFRAME 1 PC=08000000\nFRAME 2 PC=08000000\nGBA2APK_DETACHED_COMPLETE frames=2\n"
        for k in ("positive_log", "control_log"):
            self.args[k].write_text(self.log)
        for k in ("positive", "control", "reference", "control_reference"):
            self.args[k] = root/k
            self.args[k].mkdir()
            self.image(k, {"positive": 255, "reference": 248}.get(k, 0))

    def image(self, case, value):
        pixels = bytearray(W*H*3)
        pixels[(12*W+11)*3] = value
        (self.args[case]/"frame-0002.ppm").write_bytes(HEADER + pixels)

    def verify(self):
        return check(**self.args)

    def test_detached_frame_matches_rgb5(self):
        self.assertEqual(self.verify()["anchors"][0]["delta"], 1)

    def test_wrong_positive(self):
        self.image("positive", 64)
        with self.assertRaisesRegex(ValueError, "positive reference"):
            self.verify()

    def test_wrong_control(self):
        self.image("control", 64)
        with self.assertRaisesRegex(ValueError, "control reference"):
            self.verify()

    def test_wrong_oracle_pair(self):
        # Main and control both match their own references but no change is visible.
        self.image("control", 255)
        self.image("control_reference", 248)
        with self.assertRaisesRegex(ValueError, "insufficient"):
            self.verify()

    def test_requires_real_detached_completion(self):
        for missing in (READY, "GBA2APK_DETACHED_COMPLETE frames=2", "FRAME 2 PC=08000000"):
            with self.subTest(missing=missing):
                self.args["positive_log"].write_text(self.log.replace(missing, ""))
                with self.assertRaisesRegex(ValueError, "positive:"):
                    self.verify()

    def test_cli(self):
        argv = [sys.executable, str(Path(__file__).with_name("verify.py"))]
        for k, path in self.args.items():
            argv.extend(("--" + k.replace("_", "-"), str(path)))
        ok = subprocess.run(argv, text=True, capture_output=True, check=True)
        self.assertEqual(json.loads(ok.stdout)["frame"], 2)
        self.args["control_log"].write_text(READY)
        failed = subprocess.run(argv, text=True, capture_output=True)
        self.assertEqual(failed.returncode, 1)
        self.assertIn("control: need exactly one READY and COMPLETE", failed.stderr)

    def test_truncated_capture(self):
        (self.args["control"]/"frame-0002.ppm").write_bytes(HEADER)
        with self.assertRaisesRegex(ValueError, "P6"):
            self.verify()


if __name__ == "__main__":
    unittest.main()
