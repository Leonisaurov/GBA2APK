#!/usr/bin/env python3
"""Drive actual buttons in the isolated synthetic Activity. No instrumentation extras."""
import argparse
import contextlib
import re
import subprocess
import time
import unicodedata
import xml.etree.ElementTree as ET

PACKAGE = "app.gbamaker.lab.resumedialog"
ACTIVITY = PACKAGE + "/com.gitsnup.mgbaandroid.SyntheticResumeActivity"
DEVICE_XML = "/data/local/tmp/maker-resume-ui-synthetic.xml"
OFFER = "¿Retomar el 2 contra 2?"
WAITING = "Esperando a tu amigo"
PAUSED = "La pelea sigue en pausa"


def normalized(s):
    return unicodedata.normalize("NFKC", s).strip().casefold()


def clickable_bounds(root, label):
    parents = {child: parent for parent in root.iter() for child in parent}
    matches = set()
    for node in root.iter("node"):
        if normalized(node.get("text", "")) != normalized(label) or node.get("visible-to-user") == "false":
            continue
        while node is not None and node.get("clickable") != "true":
            node = parents.get(node)
        if node is None or node.get("enabled", "true") != "true":
            continue
        coords = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if coords:
            x0, y0, x1, y1 = (int(n) for n in coords.groups())
            if x1 > x0 and y1 > y0:
                matches.add(((x0 + x1) // 2, (y0 + y1) // 2))
    if len(matches) > 1:
        raise AssertionError("ambiguous button: " + label)
    return next(iter(matches), None)


def values(root):
    return [n.get("text") for n in root.iter("node") if n.get("text")]


class Runner:
    def __init__(self, adb, serial):
        self.prefix = [adb, "-s", serial]

    def adb(self, *args, timeout=20):
        return subprocess.run(self.prefix + list(args), check=True, capture_output=True,
                              text=True, timeout=timeout).stdout

    def outline(self):
        self.adb("shell", "rm", "-f", DEVICE_XML)
        self.adb("shell", "uiautomator", "dump", DEVICE_XML, timeout=15)
        return ET.fromstring(self.adb("exec-out", "cat", DEVICE_XML))

    def poll(self, test, description, seconds=50):
        deadline = time.monotonic() + seconds
        last = None
        while time.monotonic() < deadline:
            try:
                out = test()
                if out:
                    return out
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError) as error:
                last = str(error)
            time.sleep(.35)
        raise AssertionError(f"Timed out: {description}; {last or 'condition not visible'}")

    def visible(self, text):
        return self.poll(lambda: any(normalized(s) == normalized(text) for s in values(self.outline())),
                         text)

    def tap(self, text):
        x, y = self.poll(lambda: clickable_bounds(self.outline(), text), "button " + text)
        self.adb("shell", "input", "tap", str(x), str(y))

    def status(self, case, **counts):
        def state():
            for line in values(self.outline()):
                if not line.startswith("QA " + case + " "):
                    continue
                result = dict(re.findall(r"([a-z]+)=(\d+)", line))
                if all(result.get(k) == str(v) for k, v in counts.items()):
                    return line
            return None
        return self.poll(state, f"{case} counters {counts}")

    def begin(self, label):
        self.tap(label)
        self.visible(OFFER)

    def worker_entered(self, case):
        self.poll(lambda: "Worker entered: " + case in self.adb(
            "logcat", "-d", "-s", "MakerResumeUiLab", timeout=8), f"{case} I/O worker")

    def run(self, apk):
        if self.adb("shell", "getprop", "ro.kernel.qemu").strip() != "1":
            raise RuntimeError("refusing a non-emulator device")
        if self.adb("shell", "getprop", "sys.boot_completed").strip() != "1":
            raise RuntimeError("emulator not fully booted")
        self.adb("install", "-t", apk, timeout=60)
        try:
            self.adb("logcat", "-c")
            self.adb("shell", "am", "start", "-W", "-n", ACTIVITY)
            self.begin("Caso compatible")
            self.tap("Retomar")
            print("PASS real Retomar:", self.status("matched", adopted=1, freed=0, cancelled=0))

            self.begin("Caso no coincide")
            self.tap("Retomar")
            self.visible(PAUSED)
            self.tap("Mantener pausa")
            print("PASS real mismatch dialog:", self.status("mismatch", adopted=0, freed=1, cancelled=1))

            self.begin("Caso rechazo")
            self.tap("Rechazar")
            self.visible(PAUSED)
            # A fast fake peer may replace the first paused dialog with the final one.
            self.poll(lambda: "Worker entered: refused" in self.adb(
                "logcat", "-d", "-s", "MakerResumeUiLab", timeout=8), "refused response")
            time.sleep(1)
            self.tap("Mantener pausa")
            print("PASS real Rechazar:", self.status("refused", adopted=0, freed=1, cancelled=1))

            self.begin("Caso cancelado")
            self.tap("Retomar")
            self.visible(WAITING)
            self.worker_entered("cancel")
            self.tap("Cancelar")
            self.visible(PAUSED)
            self.tap("Mantener pausa")
            print("PASS real Cancelar and stale result:", self.status("cancel", adopted=0, freed=1, cancelled=1))

            self.begin("Caso segundo plano")
            self.tap("Retomar")
            self.visible(WAITING)
            self.worker_entered("background")
            self.adb("shell", "input", "keyevent", "KEYCODE_HOME")
            # An actual leave/reopen, not an Activity method called by the harness.
            time.sleep(2)
            self.adb("shell", "am", "start", "-W", "-f", "0x24000000", "-n", ACTIVITY)
            print("PASS real Home/reopen:", self.status("background", adopted=0, freed=1, cancelled=1, paused=1))

            self.tap("Caso no disponible")
            self.visible(PAUSED)
            self.tap("Cerrar juego")
            print("PASS real Cerrar:", self.status("unavailable", prepared=0, started=0, adopted=0, closed=1))
        finally:
            with contextlib.suppress(subprocess.CalledProcessError, subprocess.TimeoutExpired):
                self.adb("shell", "rm", "-f", DEVICE_XML)


def self_test():
    root = ET.fromstring("""<hierarchy>
      <node text="QA matched adopted=1" clickable="false" />
      <node text="" clickable="true" enabled="true" bounds="[30,40][100,110]">
        <node text="RETOMAR" clickable="false" />
      </node>
      <node text="Retomar" clickable="true" enabled="false" bounds="[1,2][3,4]" />
    </hierarchy>""")
    assert clickable_bounds(root, "Retomar") == (65, 75)
    assert clickable_bounds(root, "Cerrar") is None
    assert "QA matched adopted=1" in values(root)
    root.append(ET.fromstring('<node text="Retomar" clickable="true" bounds="[1,2][3,4]"/>'))
    try:
        clickable_bounds(root, "Retomar")
    except AssertionError:
        pass
    else:
        raise AssertionError("ambiguous real UI labels must not receive a tap")
    print("PASS offline UI-selector controls; no adb used")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--disposable-avd", action="store_true")
    parser.add_argument("--adb", default="adb")
    parser.add_argument("--serial")
    parser.add_argument("--apk")
    args = parser.parse_args()
    if args.self_test:
        self_test()
    elif args.disposable_avd and args.apk and re.fullmatch(r"emulator-\d+", args.serial or ""):
        Runner(args.adb, args.serial).run(args.apk)
    else:
        parser.error("test requires --disposable-avd, emulator --serial and lab --apk")
