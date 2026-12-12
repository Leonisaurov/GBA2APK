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
DIGEST = hashlib.sha256(bytes([2])+bytes(1871)).hexdigest()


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


def events(logs):
    return [re.sub(r"^I/EReaderSafLab\(\s*\d+\): ", "", line)
            for line in logs.splitlines() if line and not line.startswith("---------")]


def cancelled_picker_generation(logs):
    found = [m.group(1) for event in events(logs)
             if (m := re.fullmatch(rf"LAUNCHED ([1-9][0-9]*) {FIRST}", event))]
    if len(found) > 1:
        raise AssertionError("first picker request launched more than once")
    return int(found[0]) if found else None


def exact_trial(base):
    new = base+1
    return [
        f"LAUNCHED {base} {FIRST}", f"RESULT {base} {FIRST} 0 true false", f"CANCEL_IDLE {base} IDLE",
        f"LAUNCHED {base} {FIRST+1}", f"CAPTURED_BEFORE_RECREATE {base} {FIRST+1}",
        f"DESTROY {base} {FIRST+1}", f"CREATE {new} {FIRST+1} IDLE",
        f"RESULT {new} {FIRST+1} -1 false true", f"LAUNCHED {new} {FIRST+2}",
        f"RESULT {new} {FIRST+2} -1 true true",
        f"NATIVE_SCANNED {new} {FIRST+2} 1872 {DIGEST}", f"DRAIN_DONE {new} {FIRST+2} QUEUED",
    ]


def validate_trace(logs):
    trace = events(logs)
    base = cancelled_picker_generation(logs)
    if base is None:
        raise AssertionError("no actual cancellation picker opened")
    expected = exact_trial(base)
    def index(event):
        if trace.count(event)!=1:
            raise AssertionError("Missing or repeated trace event: "+event)
        return trace.index(event)
    # An emulator may change configuration before the scenario. Accept only
    # empty prelude owners, never a relaunch between any picker assertions.
    # Worker open/close logs may interleave.
    order = [index(f"CREATE {base} {FIRST-1} IDLE")] + [index(x) for x in expected]
    if any(a>=b for a,b in zip(order,order[1:])):
        raise AssertionError("Unexpected picker/lifecycle order")
    if index("FIXTURE_READY") >= order[1]:
        raise AssertionError("initial picker launched before its fixture was ready")
    lifecycle = [x for x in trace if x.startswith(("CREATE ","DESTROY "))]
    want_lifecycle = []
    for earlier in range(1,base):
        want_lifecycle += [f"CREATE {earlier} {FIRST-1} IDLE", f"DESTROY {earlier} {FIRST-1}"]
    want_lifecycle += [f"CREATE {base} {FIRST-1} IDLE", f"DESTROY {base} {FIRST+1}",
                       f"CREATE {base+1} {FIRST+1} IDLE", f"DESTROY {base+1} {FIRST+2}"]
    if lifecycle != want_lifecycle:
        raise AssertionError("Unexpected owner recreation or request high-water mark")
    for generation in range(1,base+2):
        index(f"NATIVE_CLOSED {generation} {int(generation==base+1)}")
    if sum(x.startswith("NATIVE_SCANNED ") for x in trace)!=1:
        raise AssertionError("Stale or duplicate result reached the queue")
    return base


def run(serial, apk):
    def adb(*args, seconds=20):
        return subprocess.check_output(("adb", "-P", "5037", "-s", serial, *args),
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
    try:
        adb("logcat","-c")
        adb("shell","am","start","-W","-n",ACTIVITY)
        mark(f"CREATE 1 {FIRST-1} IDLE")
        tap("Create synthetic dots")
        mark("FIXTURE_READY")
        tap("Open dot picker")
        base=require(lambda: cancelled_picker_generation(logs()),"first real picker launch")
        new=base+1
        documents()
        adb("shell","input","keyevent","4")
        mark(f"RESULT {base} {FIRST} 0 true false")
        mark(f"CANCEL_IDLE {base} IDLE")
        tap("Open then recreate host")
        documents()
        pick_fixture()
        mark(f"CAPTURED_BEFORE_RECREATE {base} {FIRST+1}")
        mark(f"RESULT {new} {FIRST+1} -1 false true")
        tap("Open dot picker")
        documents()
        pick_fixture()
        mark(f"DRAIN_DONE {new} {FIRST+2} QUEUED")
        mark(f"NATIVE_CLOSED {base} 0")
        tap("Close lab core")
        mark(f"DESTROY {new} {FIRST+2}")
        mark(f"NATIVE_CLOSED {new} 1")
        for earlier in range(1,base):
            mark(f"NATIVE_CLOSED {earlier} 0")
        validate_trace(logs())
        print(f"Validated picker owners {base} → {new}")
        print("EREADER_REAL_DOCUMENTSUI_NATIVE_SCAN_OK")
    finally:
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
    def fixture(base):
        lines=[]
        for generation in range(1,base):
            lines += [f"CREATE {generation} {FIRST-1} IDLE",f"DESTROY {generation} {FIRST-1}",
                      f"NATIVE_CLOSED {generation} 0"]
        lines += [f"CREATE {base} {FIRST-1} IDLE","FIXTURE_READY", *exact_trial(base),
                  f"NATIVE_CLOSED {base} 0", f"DESTROY {base+1} {FIRST+2}", f"NATIVE_CLOSED {base+1} 1"]
        return "\n".join(lines)

    # Reproduce the exact early-recreation CI trace shape and retain the
    # original generation-one scenario.
    assert validate_trace(fixture(1))==1
    clean=fixture(2)
    assert validate_trace(clean)==2
    assert validate_trace("\n".join("I/EReaderSafLab( 1636): "+x for x in clean.splitlines()))==2
    for bad in (clean.replace("NATIVE_CLOSED 3 1","NATIVE_CLOSED 3 0"),
                clean.replace(" 0 true false"," 0 false false"),
                clean.replace(" -1 false true"," -1 true true"),
                clean+f"\nNATIVE_SCANNED 3 {FIRST+1} 1872 {DIGEST}",
                clean.replace(f"CREATE 3 {FIRST+1}",f"CREATE 3 {FIRST-1}"),
                clean.replace(f"LAUNCHED 2 {FIRST+1}",f"LAUNCHED 1 {FIRST+1}"),
                clean.replace(f"NATIVE_SCANNED 3 {FIRST+2} 1872 {DIGEST}",f"NATIVE_SCANNED 3 {FIRST+2} 1872 "+64*"f")):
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
