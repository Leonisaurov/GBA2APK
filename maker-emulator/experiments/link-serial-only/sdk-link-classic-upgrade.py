#!/usr/bin/env python3
"""Single disposable Android Player: physical UI actions only, no Player storage access."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys

spec=importlib.util.spec_from_file_location("clip",Path(__file__).with_name("sdk-link-classic-clipboard.py"))
clip=importlib.util.module_from_spec(spec);spec.loader.exec_module(clip)
lab,dual=clip.lab,clip.dual


def confirm_version(d,app,wanted):
    info=d.run("shell","dumpsys","package",app,seconds=8)
    if not re.search(rb"(?m)^\s*versionCode="+str(wanted).encode()+rb"\b",info or b""):
        raise lab.Fail("Android did not report the expected installed version")
    print("Android PackageManager confirmed versionCode "+str(wanted),flush=True)


def main():
    if os.getenv("RUNNER_ENVIRONMENT")!="github-hosted" or os.getenv("MAKER_BT_CLASSIC_DISPOSABLE")!="1":
        raise lab.Fail("Refusing non-disposable Android target")
    adb=sys.argv[1];first,second,work=map(Path,sys.argv[2:])
    d=lab.Device(adb,"emulator-5558",work)
    opts=("shell","getprop")
    if (d.run(*opts,"ro.kernel.qemu").strip()!=b"1" or
        d.run(*opts,"ro.build.version.sdk").strip()!=b"35"):
        raise lab.Fail("Expected exact Android 35 emulator")
    comp=(first/"component.txt").read_text().strip()
    if re.fullmatch(r"app\.gbamaker\.game\.g[0-9a-f]{16}/com\.gitsnup\.mgbaandroid\.DirectActivity",comp) is None or            comp!=(second/"component.txt").read_text().strip():
        raise lab.Fail("No exact same-package synthetic upgrade")
    app=comp.split("/")[0]
    d.run("install","--no-streaming",str(first/"link-role0-qa.apk"),seconds=60)
    confirm_version(d,app,201)
    before=dual.capture_error_events(d,app)
    d.run("shell","am","start","-W","-n",comp,seconds=24)
    dual.prepare_game_focus(d,app,0,before)
    dims=clip.fixture_phase(d,"blue")
    dual.press_a(d,app,dims)
    clip.fixture_phase(d,"green")
    clip.upgrade(d,app,comp,second/"link-role0-qa.apk")
    confirm_version(d,app,202)
    print("PASS no-debug synthetic 201→202 single Android: real buttons created and restored pre-update save; preference survived",flush=True)


if __name__=="__main__":
    try:
        main()
    except lab.Fail as e:
        stages={"Pre-update quick save control missing","Pre-update resume setting missing",
                "Pre-update resume setting did not change","Android rejected the same-signer update",
                "Resume preference was lost across update","Post-update quick load control missing",
                "Android did not report the expected installed version","Normal Player did not render blue",
                "Normal Player did not render green"}
        sys.exit("INCONCLUSIVE single AVD upgrade: "+(str(e) if str(e) in stages else "see preceding fixed stage"))
    except (subprocess.SubprocessError,OSError,ValueError):
        sys.exit("INCONCLUSIVE single AVD upgrade: ADB/host operation failed")
