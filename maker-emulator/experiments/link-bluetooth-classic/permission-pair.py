#!/usr/bin/env python3
"""Disposable paired AVDs only: bounded UI actions, no MACs, passkeys, or raw dumps."""
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

APP = "app.gbamaker.bluetoothlab"
HOST, GUEST = "emulator-5558", "emulator-5560"
DIALOGS = {"com.android.settings", "com.android.bluetooth"}
PERMISSION = "com.android.permissioncontroller"
REMOTE = "/data/local/tmp/maker-classic-window.xml"
TAG = "MakerClassicLab"
NAME_HOST, NAME_GUEST = "MakerClassicLab-Host", "MakerClassicLab-Guest"


def center(node):
    m = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    if not m:
        return None
    x, y, xx, yy = map(int, m.groups())
    return ((x + xx) // 2, (y + yy) // 2) if x < xx and y < yy and xx < 4000 and yy < 4000 else None


def target(nodes, packages, text, pattern, witnesses=()):
    local = [n for n in nodes if n.get("package") in packages]
    labels = [n.get("text", "") for n in local]
    if not all(any(w.lower() in label.lower() for label in labels) for w in witnesses):
        return None
    valid = [center(n) for n in local if n.get("text") in text
             and re.fullmatch(pattern, n.get("resource-id", ""))
             and n.get("enabled") == "true" and n.get("clickable") == "true"]
    return valid[0] if len(valid) == 1 else None


def pairing_target(nodes, peer):
    return target(nodes, DIALOGS, {"Pair", "PAIR"}, r"android:id/button1",
                  ("pair", peer))


class Android:
    def __init__(self, adb, serial):
        if serial not in (HOST, GUEST):
            raise ValueError("unexpected serial")
        self.adb, self.serial = adb, serial

    def cmd(self, *args, timeout=8):
        p = subprocess.run([self.adb, "-s", self.serial, *args], timeout=timeout,
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
        return p.stdout.decode("utf-8", "replace").strip()

    def nodes(self):
        self.cmd("shell", "uiautomator", "dump", REMOTE, timeout=12)
        xml = self.cmd("shell", "cat", REMOTE)
        return list(ET.fromstring(xml).iter("node"))

    def tap(self, xy):
        self.cmd("shell", "input", "tap", str(xy[0]), str(xy[1]))

    def button(self, text):
        self.prompt(lambda n: target(n, {APP}, {text}, ""), 12)

    def prompt(self, predicate, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            try:
                xy = predicate(self.nodes())
                if xy:
                    self.tap(xy)
                    return
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
                pass
            time.sleep(.45)
        raise RuntimeError("expected control or stock consent not found")

    def log(self):
        pid = self.cmd("shell", "pidof", APP)
        if not re.fullmatch(r"\d+", pid):
            raise RuntimeError("probe not running")
        raw = self.cmd("logcat", "-d", "--pid=" + pid, "-s", TAG + ":I")
        return re.findall(r"MakerClassicLab:\s+([A-Z_]+)\s*$", raw, re.M)

    def observed(self, stage, after, seconds=12):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            log = self.log()
            if log.count(stage) > after:
                return
            if log and log[-1] in {"PERMISSION_REJECTED","DISCOVERY_NO_PEER","DISCOVERY_AMBIGUOUS",
                                    "DISCOVERY_TIMEOUT","BOND_START_FAILED","BOND_NOT_ESTABLISHED",
                                    "BOND_READ_UNEXPECTED"}:
                raise RuntimeError("app stage " + log[-1])
            time.sleep(.4)
        raise RuntimeError("missing new app observation " + stage)

    def action(self, button, stage):
        after = self.log().count(stage)
        self.button(button)
        self.observed(stage, after)


def exercise(adb):
    if os.getenv("RUNNER_ENVIRONMENT") != "github-hosted" or os.getenv("MAKER_BT_CLASSIC_DISPOSABLE") != "1":
        raise RuntimeError("not a disposable runner")
    host, guest = Android(adb, HOST), Android(adb, GUEST)
    for a in (host, guest):
        if a.cmd("shell", "getprop", "ro.kernel.qemu") != "1" or a.cmd(
            "shell", "getprop", "ro.build.version.sdk") != "35" or a.cmd(
            "shell", "getprop", "persist.sys.locale") not in {"", "en-US"}:
            raise RuntimeError("unexpected emulator SDK or non-US test locale")
        a.cmd("shell", "wm", "dismiss-keyguard")
        a.action("2. Encender Bluetooth", "PERMISSIONS_REQUIRED")
        before = a.log().count("PERMISSIONS_GRANTED")
        a.button("1. Permisos de dispositivos cercanos")
        a.prompt(lambda n: target(n, {PERMISSION}, {"Allow", "ALLOW"},
                 PERMISSION + r":id/permission_allow_button", ("Maker Classic Lab", "nearby")), 16)
        a.observed("PERMISSIONS_GRANTED", before)
        a.button("2. Encender Bluetooth")
        # Some stock AOSP images already boot with the controller enabled.
        if not a.log().count("ADAPTER_ON"):
            try:
                a.prompt(lambda n: target(n, DIALOGS, {"Allow", "ALLOW"},
                    r"android:id/button1", ("Bluetooth", "Maker Classic Lab")), 7)
            except RuntimeError:
                pass
        a.observed("ADAPTER_ON", 0)
        print("PASS {}: app path denied before stock Nearby Devices consent and granted after".format(a.serial), flush=True)
    host.action("Anfitrión: verificar vínculo", "BOND_READ_EMPTY")
    guest.action("Invitado: verificar vínculo", "BOND_READ_EMPTY")
    guest.action("Invitado: nombre de prueba", "GUEST_NAME_SET")
    host.button("Anfitrión: visible en la radio")
    host.prompt(lambda n: target(n, DIALOGS, {"Allow","ALLOW"},
                r"android:id/button1", ("visible",)), 15)
    host.observed("DISCOVERABLE_APPROVED", 0)
    guest.button("Invitado: buscar anfitrión")
    guest.observed("DISCOVERY_ONE_PEER", 0, 30)
    print("PASS: stock discoverability approved; guest discovered one named Classic host", flush=True)
    guest.button("Invitado: emparejar anfitrión")
    guest.observed("BOND_REQUESTED", 0)
    # Each system prompt is confirmed only on its own AVD and expected named peer.
    end, confirmed = time.monotonic() + 22, set()
    while len(confirmed) < 2 and time.monotonic() < end:
        for a, peer in ((host, NAME_GUEST), (guest, NAME_HOST)):
            if a in confirmed:
                continue
            try:
                xy = pairing_target(a.nodes(), peer)
                if xy:
                    a.tap(xy)
                    confirmed.add(a)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
                pass
        time.sleep(.35)
    if len(confirmed) != 2:
        raise RuntimeError("matching stock pairing controls not seen on both AVDs")
    guest.observed("BOND_CONFIRMED", 0, 22)
    host.action("Anfitrión: verificar vínculo", "BOND_READ_GUEST")
    guest.action("Invitado: verificar vínculo", "BOND_READ_HOST")
    print("PASS: both Android apps read exactly one expected BOND_BONDED peer; RFCOMM not exercised", flush=True)


def selftest():
    def nodes(s):
        return list(ET.fromstring("<root>" + s + "</root>").iter("node"))
    pair = ('<node package="com.android.settings" text="Pair with MakerClassicLab-Host?"/>'
            '<node package="com.android.settings" text="Pair" enabled="true" clickable="true"'
            ' resource-id="android:id/button1" bounds="[0,1][4,9]"/>')
    assert pairing_target(nodes(pair), NAME_HOST) == (2, 5)
    assert pairing_target(nodes(pair), NAME_GUEST) is None
    assert pairing_target(nodes(pair.replace("com.android.settings", APP)), NAME_HOST) is None
    assert pairing_target(nodes(pair.replace("button1", "button2")), NAME_HOST) is None
    assert pairing_target(nodes(pair + pair), NAME_HOST) is None
    assert pairing_target(nodes(pair.replace("[4,9]", "[9999,9]")), NAME_HOST) is None
    print("PASS pairing selector scoped by package, expected peer, one visible positive button")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        selftest()
    elif len(sys.argv) == 2:
        try:
            exercise(sys.argv[1])
        except RuntimeError as e:
            sys.exit("INCONCLUSIVE permission/pair lab: " + str(e))
        except (subprocess.SubprocessError, ET.ParseError):
            sys.exit("INCONCLUSIVE permission/pair lab: ADB/UI operation failed")
    else:
        sys.exit("supply explicit disposable SDK adb path or --self-test")
