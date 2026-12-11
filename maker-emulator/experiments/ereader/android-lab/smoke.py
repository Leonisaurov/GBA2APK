#!/usr/bin/env python3
"""Disposable AOSP only. Exercises the system DocumentsUI, not a mock picker."""
import argparse
import hashlib
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PACKAGE = "org.gba2apk.ereadersaflab"
ACTIVITY = PACKAGE + "/com.gitsnup.mgbaandroid.ReaderSafActivity"
FIRST = 0x7301
NAME = "gba2apk-saf-qa-dots.raw"
DIGEST = hashlib.sha256(bytes((17+29*i) % 256 for i in range(1872))).hexdigest()


def tap_point(xml, labels, picker=False):
    for label in labels:
        for node in ET.fromstring(xml).iter("node"):
            if label not in (node.get("text"), node.get("content-desc")):
                continue
            if picker and "documentsui" not in node.get("package", ""):
                continue
            bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
            if bounds:
                x, y, xx, yy = map(int, bounds.groups())
                if xx > x and yy > y:
                    return ((x+xx)//2, (y+yy)//2)
    raise LookupError(str(labels))


def validate_trace(logs):
    expected = [
        f"CREATE 1 {FIRST-1} IDLE", "FIXTURE_READY",
        f"LAUNCHED 1 {FIRST}", f"RESULT 1 {FIRST} 0 true false", "CANCEL_IDLE 1 IDLE",
        f"LAUNCHED 1 {FIRST+1}", f"DESTROY 1 {FIRST+1}",
        f"CREATE 2 {FIRST+1} IDLE", f"RESULT 2 {FIRST+1} -1 false true",
        f"LAUNCHED 2 {FIRST+2}", f"RESULT 2 {FIRST+2} -1 true true",
        f"QUEUED 2 {FIRST+2} 1872 {DIGEST}", f"DRAIN_DONE 2 {FIRST+2} QUEUED",
    ]
    for line in expected:
        if logs.count(line) != 1:
            raise AssertionError(f"Missing or repeated trace event: {line}")
    if logs.count("QUEUED ") != 1:
        raise AssertionError("Stale or duplicate result reached the queue")
    # Consecutive app and worker log entries may interleave, but the worker
    # completion and visible marker are fenced by the exact request code.
    begin, cancelled, old_launch, retired, new, stale, fresh = [
        logs.index(expected[i]) for i in (0,4,5,6,7,8,9)]
    if not begin < cancelled < old_launch < retired < new < stale < fresh:
        raise AssertionError("Unexpected picker/lifecycle order")


def run(serial, apk):
    def adb(*args, seconds=20):
        return subprocess.check_output(("adb", "-s", serial, *args),
                                       encoding="utf-8", timeout=seconds).strip()

    def require(predicate, reason, seconds=30):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            try:
                result = predicate()
            except (subprocess.SubprocessError, LookupError, ET.ParseError):
                result = None
            if result:
                return result
            time.sleep(.5)
        raise AssertionError(reason)

    def logs():
        return adb("logcat", "-d", "-v", "brief", "EReaderSafLab:I", "*:S")

    def mark(value):
        require(lambda: re.search(r"(?m): "+re.escape(value)+r"$", logs()), value)

    def snapshot():
        adb("shell","uiautomator","dump","/data/local/tmp/ereader-saf-qa.xml")
        return adb("shell","cat","/data/local/tmp/ereader-saf-qa.xml")

    def tap(*labels, picker=False):
        x,y=require(lambda: tap_point(snapshot(), labels, picker), "visible control: "+str(labels))
        adb("shell","input","tap",str(x),str(y))

    def documents():
        require(lambda: re.search(r'mResumedActivity:.*documentsui|topResumedActivity=.*documentsui',
                                 adb("shell","dumpsys","activity","activities"),re.IGNORECASE),
                "system DocumentsUI did not open")

    def pick_fixture():
        state=snapshot()
        try:
            x,y=tap_point(state,(NAME,),True)
        except LookupError:
            tap("Show roots","Open navigation drawer",picker=True)
            tap("Downloads","Download",picker=True)
            tap(NAME,picker=True)
        else:
            adb("shell","input","tap",str(x),str(y))

    assert re.fullmatch(r"emulator-[0-9]{4}", serial), "only a disposable emulator"
    assert adb("shell","getprop","ro.kernel.qemu") == "1", "not an emulator"
    assert adb("shell","getprop","ro.build.version.sdk") == "35", "expected AOSP API 35"
    adb("install", apk, seconds=50)
    previous=adb("shell","settings","get","global","always_finish_activities")
    try:
        adb("logcat","-c")
        adb("shell","settings","put","global","always_finish_activities","0")
        adb("shell","am","start","-W","-n",ACTIVITY)
        mark(f"CREATE 1 {FIRST-1} IDLE")
        tap("Create synthetic dots")
        mark("FIXTURE_READY")
        tap("Open dot picker")
        documents()
        adb("shell","input","keyevent","4")
        mark("CANCEL_IDLE 1 IDLE")
        adb("shell","settings","put","global","always_finish_activities","1")
        tap("Open dot picker")
        documents()
        mark(f"DESTROY 1 {FIRST+1}")
        # The stopped original is already destroyed. Prevent the newly
        # created host from being destroyed during the fresh control attempt.
        adb("shell","settings","put","global","always_finish_activities","0")
        pick_fixture()
        mark(f"RESULT 2 {FIRST+1} -1 false true")
        tap("Open dot picker")
        documents()
        pick_fixture()
        mark(f"DRAIN_DONE 2 {FIRST+2} QUEUED")
        validate_trace(logs())
        print("EREADER_REAL_DOCUMENTSUI_CANCEL_RECREATE_FRESH_OK")
    finally:
        if previous in ("0","1"):
            adb("shell","settings","put","global","always_finish_activities",previous)
        else:
            adb("shell","settings","delete","global","always_finish_activities")
        # The workflow discards the entire AVD after diagnostics.
        adb("shell","rm","-f","/data/local/tmp/ereader-saf-qa.xml")


def self_test():
    xml = '<hierarchy><node package="com.android.documentsui" text="'+NAME+'" bounds="[10,20][30,80]"/></hierarchy>'
    assert tap_point(xml,(NAME,),True)==(20,50)
    wrong=xml.replace("com.android.documentsui","org.fake")
    try:
        tap_point(wrong,(NAME,),True)
    except LookupError:
        pass
    else:
        raise AssertionError("non-picker node passed picker-gated selection")
    clean = "\n".join((
        f"CREATE 1 {FIRST-1} IDLE", "FIXTURE_READY", f"LAUNCHED 1 {FIRST}",
        f"RESULT 1 {FIRST} 0 true false", "CANCEL_IDLE 1 IDLE", f"LAUNCHED 1 {FIRST+1}",
        f"DESTROY 1 {FIRST+1}", f"CREATE 2 {FIRST+1} IDLE", f"RESULT 2 {FIRST+1} -1 false true",
        f"LAUNCHED 2 {FIRST+2}", f"RESULT 2 {FIRST+2} -1 true true",
        f"QUEUED 2 {FIRST+2} 1872 {DIGEST}", f"DRAIN_DONE 2 {FIRST+2} QUEUED",
    ))
    validate_trace(clean)
    for bad in (clean.replace(" -1 false true"," -1 true true"),
                clean+f"\nQUEUED 2 {FIRST+1} 1872 {DIGEST}",
                clean.replace(f"CREATE 2 {FIRST+1}",f"CREATE 2 {FIRST-1}"),
                clean.replace(f"QUEUED 2 {FIRST+2} 1872 {DIGEST}",f"QUEUED 2 {FIRST+2} 1872 "+64*"f")):
        try:
            validate_trace(bad)
        except AssertionError:
            continue
        raise AssertionError("unsafe trace accepted")
    print("PASS trace/UI selector self-tests (no Android run)")


if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--serial")
    p.add_argument("--apk")
    a=p.parse_args()
    if a.self_test:
        self_test()
    elif a.disposable_avd and a.serial and a.apk:
        run(a.serial,a.apk)
    else:
        p.error("requires --self-test or --disposable-avd with serial and APK")
