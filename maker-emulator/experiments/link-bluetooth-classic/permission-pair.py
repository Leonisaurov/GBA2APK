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



def probe_nearby_target(nodes):
    # Only the probe's unique ScrollView and exact request Button. Reject
    # clipped, overlapping or foreign windows, not just matching text in XML.
    if any(n.get("package") != APP for n in nodes):
        return None
    def rect(n):
        m = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds", ""))
        return tuple(map(int, m.groups())) if m and center(n) else None
    panes = [n for n in nodes if n.get("class") == "android.widget.ScrollView"
             and n.get("content-desc") == "maker_classic_probe_scroll"]
    buttons = [n for n in nodes if n.get("class") == "android.widget.Button"
               and n.get("text") == "1. Permisos de dispositivos cercanos"
               and n.get("content-desc") == "maker_classic_nearby_request"
               and n.get("enabled") == "true" and n.get("clickable") == "true"]
    if len(panes) != 1 or len(buttons) != 1 or buttons[0] not in list(panes[0].iter("node")):
        return None
    pane, button = rect(panes[0]), rect(buttons[0])
    if not pane or not button:
        return None
    x, y, xx, yy = button
    # App-side insets + margins ensure a fully visible Android button. Reject
    # partial scroll clipping even where XML still reports it as clickable.
    if xx-x < 24 or yy-y < 32 or not (pane[0]+4 < x < xx < pane[2]-4
                                     and pane[1]+12 < y < yy < pane[3]-12):
        return None
    return center(buttons[0])


def probe_viewport(nodes):
    if any(n.get("package") != APP for n in nodes):
        return None
    panes = [n for n in nodes if n.get("class") == "android.widget.ScrollView"
             and n.get("content-desc") == "maker_classic_probe_scroll"]
    if len(panes) != 1:
        return None
    m = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", panes[0].get("bounds", ""))
    if not m or not center(panes[0]):
        return None
    return tuple(map(int, m.groups()))


def socket_target(nodes, text):
    r = probe_viewport(nodes)
    point = target(nodes, {APP}, {text}, "")
    if not r or not point:
        return None
    x, y, xx, yy = r
    return point if x+24 < point[0] < xx-24 and y+50 < point[1] < yy-90 else None


def window_category(nodes):
    packages = {n.get("package") for n in nodes}
    # These are fixed labels, never dump a package or visible text supplied
    # by the device. The hierarchy may contain a pairing passkey.
    categories = []
    for name, group in (
        ("probe", {APP}), ("permission_controller", {PERMISSION}),
        ("bluetooth_or_settings", DIALOGS), ("system_ui", {"com.android.systemui"}),
        ("launcher", {"com.android.launcher3", "com.android.launcher3.go"}),
    ):
        if packages & group:
            categories.append(name)
    return "+".join(categories) if categories else "other"


NEARBY_MARKERS = frozenset({
    "NEARBY_POINTER_DOWN", "NEARBY_POINTER_UP", "NEARBY_POINTER_CANCEL",
    "NEARBY_ACTIVITY_DOWN_INSIDE", "NEARBY_ACTIVITY_DOWN_OTHER", "NEARBY_ACTIVITY_TARGET_HIDDEN",
    "NEARBY_CLICK_RECEIVED", "NEARBY_CLICK_FOCUSED", "NEARBY_CLICK_UNFOCUSED",
    "NEARBY_DUPLICATE_BLOCKED", "NEARBY_ALREADY_GRANTED", "NEARBY_DISPATCH_RETURNED",
    "NEARBY_DISPATCH_REJECTED", "NEARBY_FOCUS_LEFT", "NEARBY_FOCUS_RETURNED",
    "NEARBY_RESULT_EMPTY", "NEARBY_RESULT_PARTIAL", "NEARBY_RESULT_COMPLETE",
    "PERMISSIONS_DENIED", "PERMISSIONS_GRANTED",
})


def nearby_status(log, start):
    return ",".join(dict.fromkeys(m for m in log[start:] if m in NEARBY_MARKERS)) or "none"


def request_nearby(a, measured):
    before = a.log()
    def same_control(nodes):
        point = probe_nearby_target(nodes)
        return point if point == measured else None
    try:
        a.prompt("nearby_request_button", same_control, 16, stable=True)
        try:
            a.observed("NEARBY_POINTER_DOWN", before.count("NEARBY_POINTER_DOWN"), 4)
        except ObservationMissing:
            # Retry touch delivery, not the permission request. Abort if the
            # first tap reached either the target handler or request path.
            first = a.log()
            a.stage("nearby_first_trace", nearby_status(first, len(before)))
            if not may_retry_touch(first, before):
                raise
            a.prompt("nearby_request_dwell", same_control, 16, stable=True,
                     press=lambda xy: a.dwell(xy, before))
            a.observed("NEARBY_POINTER_DOWN", before.count("NEARBY_POINTER_DOWN"))
        a.observed("NEARBY_POINTER_UP", before.count("NEARBY_POINTER_UP"))
        a.observed("NEARBY_CLICK_RECEIVED", before.count("NEARBY_CLICK_RECEIVED"))
        a.observed("NEARBY_DISPATCH_RETURNED", before.count("NEARBY_DISPATCH_RETURNED"))
        a.prompt("nearby_dialog", lambda n: target(n, {PERMISSION}, {"Allow", "ALLOW"},
                 PERMISSION + r":id/permission_allow_button", ("Maker Classic Lab", "nearby")), 16)
        a.observed("PERMISSIONS_GRANTED", before.count("PERMISSIONS_GRANTED"))
    finally:
        # Include only fixed markers from this request, not prior launches.
        try:
            outcome = nearby_status(a.log(), len(before))
        except (RuntimeError, subprocess.SubprocessError):
            outcome = "unavailable"
        print("CLASSIC_TIER2 {} nearby_trace {}".format(a.role, outcome), flush=True)


def pairing_target(nodes, peer):
    return target(nodes, DIALOGS, {"Pair", "PAIR"}, r"android:id/button1",
                  ("pair", peer))


class ObservationMissing(RuntimeError):
    pass


def may_retry_touch(log, before):
    stop = {"NEARBY_POINTER_DOWN", "NEARBY_POINTER_UP", "NEARBY_POINTER_CANCEL",
            "NEARBY_CLICK_RECEIVED", "NEARBY_DISPATCH_RETURNED",
            "NEARBY_DISPATCH_REJECTED", "PERMISSIONS_GRANTED", "PERMISSIONS_DENIED"}
    return all(log.count(mark) == before.count(mark) for mark in stop)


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
        # uiautomator can print an error yet exit 0; never read a previous window.
        self.cmd("shell", "rm", "-f", REMOTE)
        self.cmd("shell", "uiautomator", "dump", REMOTE, timeout=12)
        xml = self.cmd("shell", "cat", REMOTE)
        return list(ET.fromstring(xml).iter("node"))

    @property
    def role(self):
        return "host" if self.serial == HOST else "guest"

    def stage(self, label, outcome):
        print("CLASSIC_TIER2 {} {} {}".format(self.role, label, outcome), flush=True)

    def tap(self, xy):
        self.cmd("shell", "input", "tap", str(xy[0]), str(xy[1]))

    def dwell(self, xy, before):
        if not may_retry_touch(self.log(), before):
            raise RuntimeError(self.role + " nearby_request_dwell late input; won't repeat")
        x, y = map(str, xy)
        self.cmd("shell", "input", "touchscreen", "swipe", x, y, x, y, "120")

    def button(self, text, label):
        return self.prompt(label + "_button", lambda n: target(n, {APP}, {text}, ""), 12)

    def prompt(self, label, predicate, seconds, stable=False, press=None):
        self.stage(label, "begin")
        windows = set()
        dumps = 0
        last_xy = None
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            try:
                nodes = self.nodes()
                windows.add(window_category(nodes))
                dumps += 1
                xy = predicate(nodes)
                if xy and (not stable or xy == last_xy):
                    (press or self.tap)(xy)
                    self.stage(label, "tap")
                    return xy
                last_xy = xy
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
                last_xy = None
            time.sleep(.45)
        raise RuntimeError("{} {} no_control dumps={} window={}".format(
            self.role, label, dumps, ",".join(sorted(windows)) or "unavailable"))

    def log(self):
        pid = self.cmd("shell", "pidof", APP)
        if not re.fullmatch(r"\d+", pid):
            raise RuntimeError("probe not running")
        raw = self.cmd("logcat", "-d", "--pid=" + pid, "-s", TAG + ":I")
        return re.findall(r"MakerClassicLab:\s+([A-Z_]+)\s*$", raw, re.M)

    def async_elapsed_us(self, native):
        pid = self.cmd("shell", "pidof", APP)
        if not re.fullmatch(r"\d+", pid):
            raise RuntimeError("probe not running")
        raw = self.cmd("logcat", "-d", "--pid=" + pid, "-s", TAG + ":I")
        label = "NATIVE_RFCOMM_TLS_8_TRANSFERS_" if native else "ASYNC_RFCOMM_TLS_100_ROUNDS_"
        samples = re.findall(r"MakerClassicLab:\s+" + label + self.role.upper()
                             + r" ([1-9][0-9]{0,7})us\s*$", raw, re.M)
        if len(samples) != 1:
            raise RuntimeError(self.role + " missing or ambiguous timing of async Bluetooth rounds")
        return int(samples[0])

    def socket_button(self, text, label):
        self.stage(label, "begin")
        for attempt in range(3):
            nodes = self.nodes()
            r = probe_viewport(nodes)
            if r is None:
                raise RuntimeError(self.role + " " + label + " foreign-or-missing-probe")
            xy = socket_target(nodes, text)
            if xy:
                self.tap(xy)
                self.stage(label, "tap")
                return
            if attempt < 2:
                x, y, xx, yy = r
                mid = (x+xx)//2
                self.cmd("shell", "input", "touchscreen", "swipe", str(mid),
                         str(y+(yy-y)*3//4), str(mid), str(y+(yy-y)//3), "300")
        raise RuntimeError(self.role + " " + label + " no-safe-control")

    def observed(self, stage, after, seconds=12):
        self.stage(stage, "await")
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            log = self.log()
            if log.count(stage) > after:
                self.stage(stage, "observed")
                return
            if log and log[-1] in {"PERMISSION_REJECTED","DISCOVERY_NO_PEER","DISCOVERY_AMBIGUOUS",
                                    "DISCOVERY_TIMEOUT","BOND_START_FAILED","BOND_NOT_ESTABLISHED",
                                    "BOND_READ_UNEXPECTED","BOND_REQUIRED","RFCOMM_SETUP_FAILED",
                                    "RFCOMM_TIMEOUT","RFCOMM_BYTES_MISMATCH_OR_IO"}:
                raise RuntimeError(self.role + " " + stage + " app_rejected=" + log[-1])
            time.sleep(.4)
        raise ObservationMissing(self.role + " " + stage + " no_new_app_observation")

    def action(self, button, stage):
        after = self.log().count(stage)
        point = self.button(button, stage)
        self.observed(stage, after)
        return point


def exercise_secure_rfcomm(host, guest, publish=True):
    h, g = host.log(), guest.log()
    host.socket_button("Anfitrión: abrir servidor RFCOMM", "rfcomm_listen")
    host.observed("RFCOMM_LISTENING", h.count("RFCOMM_LISTENING"))
    guest.socket_button("Invitado: probar conexión RFCOMM", "rfcomm_connect")
    guest.observed("RFCOMM_CONNECTED_BONDED", g.count("RFCOMM_CONNECTED_BONDED"), 26)
    host.observed("RFCOMM_ACCEPTED_BONDED", h.count("RFCOMM_ACCEPTED_BONDED"))
    guest.observed("RFCOMM_OK_GUEST", g.count("RFCOMM_OK_GUEST"))
    host.observed("RFCOMM_OK_HOST", h.count("RFCOMM_OK_HOST"))
    if publish:
        print("PASS: secure Classic RFCOMM exchanged and verified the synthetic transcript on both Android apps", flush=True)


def tls_consent(nodes, accept):
    return target(nodes, {APP}, {"Autorizar" if accept else "Rechazar",
                                 "AUTORIZAR" if accept else "RECHAZAR"},
                  r"android:id/button" + ("1" if accept else "2"),
                  ("Autorizar sesión TLS del invitado emparejado",))


def private_handoff(host, guest):
    # shell v2 propagates the remote status and keeps remote stderr separate.
    # exec-out merges remote errors into its stdout and supplies no reliable
    # remote exit status. Avoid nested shell quoting for the app sandbox.
    fmt = rb"CB1\.[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{32}"
    def call(phone, operation, *args, data=None):
        process = subprocess.run([phone.adb, "-s", phone.serial, "shell", "-T", "run-as", APP, *args],
                                 input=data if data is not None else b"", stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, timeout=10)
        if process.returncode or process.stderr:
            error = process.stderr
            kind = ("not-debuggable" if b"not debuggable" in error else
                    "missing" if b"No such file" in error else
                    "permission" if b"Permission denied" in error else "unknown")
            raise RuntimeError("disposable TLS handoff " + operation + " failed (" + kind + ")")
        return process.stdout
    secret = call(host, "read", "/system/bin/cat", "files/ci-invite-out")
    try:
        call(host, "unlink", "/system/bin/rm", "files/ci-invite-out")
        if not re.fullmatch(fmt, secret):
            raise RuntimeError("invalid disposable TLS handoff format")
        call(guest, "prepare", "/system/bin/mkdir", "-p", "files")
        echoed = call(guest, "write", "/system/bin/tee", "files/ci-invite-in", data=secret)
        if echoed != secret:
            raise RuntimeError("disposable TLS handoff write mismatch")
    finally:
        del secret


def exercise_tls_serial(host, guest, accept, native=False):
    h, g = host.log(), guest.log()
    host.socket_button("Anfitrión: prueba TLS por Bluetooth", "tls_listen")
    host.observed("RFCOMM_TLS_LISTENING", h.count("RFCOMM_TLS_LISTENING"), 18)
    private_handoff(host, guest)
    guest.socket_button("Invitado: ingresar invitación TLS", "tls_connect")
    host.observed("RFCOMM_TLS_APPROVAL_REQUIRED", h.count("RFCOMM_TLS_APPROVAL_REQUIRED"), 28)
    host.prompt("tls_user_consent", lambda n: tls_consent(n, accept), 11)
    prefix = "RFCOMM_NATIVE_OK_" if native else "RFCOMM_TLS_ASYNC_OK_"
    if accept:
        host.observed(prefix + "HOST", h.count(prefix + "HOST"), 25)
        guest.observed(prefix + "GUEST", g.count(prefix + "GUEST"), 25)
        if native:
            for a, before, role in ((host, h, "HOST"), (guest, g, "GUEST")):
                mark = "RFCOMM_NATIVE_CORE_STARTED_" + role
                if a.log().count(mark) != before.count(mark)+1:
                    raise RuntimeError("missing or ambiguous native fixture start")
        print("PASS: both native mGBA cores completed 8 synthetic cable transactions and 2 epochs over pinned TLS and RFCOMM"
              if native else "PASS: 100 independent bilateral GBA serial rounds crossed pinned TLS and secure RFCOMM", flush=True)
        print("Emulated {} elapsed: host={} us, guest={} us".format(
            "native fixture" if native else "100 bilateral rounds",
            host.async_elapsed_us(native), guest.async_elapsed_us(native)), flush=True)
    else:
        for a, before, role in ((host, h, "HOST"), (guest, g, "GUEST")):
            fail, ok = "RFCOMM_TLS_EXCHANGE_FAILED", prefix + role
            a.observed(fail, before.count(fail), 24)
            log = a.log()
            if log.count(ok) != before.count(ok):
                raise RuntimeError("serial succeeded after explicit denial")
            start = "RFCOMM_NATIVE_CORE_STARTED_" + role
            if native and log.count(start) != before.count(start):
                raise RuntimeError("native core reached after explicit denial")
        print("PASS: explicit rejection prevented GBA serial exchange on both AVDs", flush=True)


def exercise(adb, rfcomm=False, tls=False, native=False):
    if os.getenv("RUNNER_ENVIRONMENT") != "github-hosted" or os.getenv("MAKER_BT_CLASSIC_DISPOSABLE") != "1":
        raise RuntimeError("not a disposable runner")
    host, guest = Android(adb, HOST), Android(adb, GUEST)
    for a in (host, guest):
        if a.cmd("shell", "getprop", "ro.kernel.qemu") != "1" or a.cmd(
            "shell", "getprop", "ro.build.version.sdk") != "35" or a.cmd(
            "shell", "getprop", "persist.sys.locale") not in {"", "en-US"}:
            raise RuntimeError("unexpected emulator SDK or non-US test locale")
        a.cmd("shell", "wm", "dismiss-keyguard")
        negative_target = a.action("2. Encender Bluetooth", "PERMISSIONS_REQUIRED")
        request_nearby(a, negative_target)
        a.button("2. Encender Bluetooth", "adapter_enable")
        # Some stock AOSP images already boot with the controller enabled.
        if not a.log().count("ADAPTER_ON"):
            try:
                a.prompt("adapter_enable_dialog", lambda n: target(n, DIALOGS, {"Allow", "ALLOW"},
                    r"android:id/button1", ("Bluetooth", "Maker Classic Lab")), 7)
            except RuntimeError as e:
                # If the adapter was already ON, the dialog is not expected.
                if not a.log().count("ADAPTER_ON"):
                    raise e
        a.observed("ADAPTER_ON", 0)
        print("PASS {}: app path denied before stock Nearby Devices consent and granted after".format(a.serial), flush=True)
    host.action("Anfitrión: verificar vínculo", "BOND_READ_EMPTY")
    guest.action("Invitado: verificar vínculo", "BOND_READ_EMPTY")
    guest.action("Invitado: nombre de prueba", "GUEST_NAME_SET")
    host.button("Anfitrión: visible en la radio", "discoverable_request")
    host.prompt("discoverable_dialog", lambda n: target(n, DIALOGS, {"Allow","ALLOW"},
                r"android:id/button1", ("visible",)), 15)
    host.observed("DISCOVERABLE_APPROVED", 0)
    guest.button("Invitado: buscar anfitrión", "inquiry")
    guest.observed("DISCOVERY_ONE_PEER", 0, 30)
    print("PASS: stock discoverability approved; guest discovered one named Classic host", flush=True)
    guest.button("Invitado: emparejar anfitrión", "bond_request")
    guest.observed("BOND_REQUESTED", 0)
    # Each system prompt is confirmed only on its own AVD and expected named peer.
    end, confirmed = time.monotonic() + 22, set()
    windows = {host: set(), guest: set()}
    host.stage("pairing_dialog", "begin")
    guest.stage("pairing_dialog", "begin")
    while len(confirmed) < 2 and time.monotonic() < end:
        for a, peer in ((host, NAME_GUEST), (guest, NAME_HOST)):
            if a in confirmed:
                continue
            try:
                nodes = a.nodes()
                windows[a].add(window_category(nodes))
                xy = pairing_target(nodes, peer)
                if xy:
                    a.tap(xy)
                    confirmed.add(a)
                    a.stage("pairing_dialog", "tap")
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
                pass
        time.sleep(.35)
    if len(confirmed) != 2:
        missing = " ".join(a.role + "=" + (",".join(sorted(windows[a])) or "unavailable")
                           for a in (host, guest) if a not in confirmed)
        raise RuntimeError("pairing_dialog no_control " + missing)
    guest.observed("BOND_CONFIRMED", 0, 22)
    host.action("Anfitrión: verificar vínculo", "BOND_READ_GUEST")
    guest.action("Invitado: verificar vínculo", "BOND_READ_HOST")
    print("PASS: both Android apps read exactly one expected BOND_BONDED peer (tier 2)", flush=True)
    if rfcomm:
        exercise_secure_rfcomm(host, guest)
    if tls:
        exercise_tls_serial(host, guest, False, native)
        exercise_tls_serial(host, guest, True, native)
    if not (rfcomm or tls):
        print("RFCOMM not exercised", flush=True)


def selftest():
    def nodes(s):
        return list(ET.fromstring("<root>" + s + "</root>").iter("node"))
    pair = ('<node package="com.android.settings" text="Pair with MakerClassicLab-Host?"/>'
            '<node package="com.android.settings" text="Pair" enabled="true" clickable="true"'
            ' resource-id="android:id/button1" bounds="[0,1][4,9]"/>')
    assert pairing_target(nodes(pair), NAME_HOST) == (2, 5)
    prompt = ('<node package="' + APP + '" text="Autorizar sesión TLS del invitado emparejado"/>'
              '<node package="' + APP + '" text="Rechazar" enabled="true" clickable="true"'
              ' resource-id="android:id/button2" bounds="[0,1][4,9]"/>')
    assert tls_consent(nodes(prompt), False) == (2, 5)
    assert tls_consent(nodes(prompt), True) is None
    assert tls_consent(nodes(prompt.replace("Autorizar sesión TLS", "Otra sesión TLS")), False) is None
    assert pairing_target(nodes(pair), NAME_GUEST) is None
    assert pairing_target(nodes(pair.replace("com.android.settings", APP)), NAME_HOST) is None
    assert pairing_target(nodes(pair.replace("button1", "button2")), NAME_HOST) is None
    assert pairing_target(nodes(pair + pair), NAME_HOST) is None
    assert pairing_target(nodes(pair.replace("[4,9]", "[9999,9]")), NAME_HOST) is None
    assert window_category(nodes(pair)) == "bluetooth_or_settings"
    assert window_category(nodes(pair.replace("com.android.settings", "other.secret")
                                      .replace("MakerClassicLab-Host", "123456"))) == "other"
    assert window_category(nodes('<node package="com.android.systemui"/>'
                                 '<node package="app.gbamaker.bluetoothlab"/>')) == "probe+system_ui"
    class Stub(Android):
        def __init__(self):
            super().__init__("/unused/adb", HOST)
            self.calls = []
            self.events = []
        def log(self):
            return self.events
        def cmd(self, *args, timeout=8):
            self.calls.append(args)
            if args[:2] == ("shell", "cat"):
                return "<root><node/></root>"
            return ""
    stub = Stub()
    assert len(stub.nodes()) == 1
    assert stub.calls == [("shell", "rm", "-f", REMOTE),
                          ("shell", "uiautomator", "dump", REMOTE),
                          ("shell", "cat", REMOTE)]
    try:
        stub.prompt("nearby_dialog", lambda n: None, 0)
    except RuntimeError as err:
        assert str(err) == "host nearby_dialog no_control dumps=0 window=unavailable"
    else:
        raise AssertionError("missing staged timeout")
    assert nearby_status(["NEARBY_CLICK_RECEIVED", "SECRET_FROM_DEVICE",
                          "NEARBY_RESULT_EMPTY", "NEARBY_RESULT_EMPTY"], 1) == "NEARBY_RESULT_EMPTY"
    assert nearby_status(["SECRET_FROM_DEVICE"], 0) == "none"
    stub.dwell((200, 77), [])
    assert stub.calls[-1] == ("shell", "input", "touchscreen", "swipe", "200", "77",
                              "200", "77", "120")
    stub.events = ["NEARBY_POINTER_DOWN"]
    before = len(stub.calls)
    try:
        stub.dwell((200, 77), [])
    except RuntimeError as err:
        assert "late input" in str(err) and len(stub.calls) == before
    else:
        raise AssertionError("retry sent after observed pointer")
    assert may_retry_touch(["NEARBY_ACTIVITY_DOWN_OTHER"], [])
    assert not may_retry_touch(["NEARBY_POINTER_CANCEL"], [])
    assert not may_retry_touch(["NEARBY_DISPATCH_RETURNED"], [])
    assert not may_retry_touch(["PERMISSIONS_DENIED"], [])
    probe = ('<node package="{0}" class="android.widget.ScrollView" content-desc="maker_classic_probe_scroll"'
             ' bounds="[0,0][400,800]"><node package="{0}" class="android.widget.Button"'
             ' text="1. Permisos de dispositivos cercanos" content-desc="maker_classic_nearby_request"'
             ' clickable="true" enabled="true" bounds="[24,50][376,105]"/></node>').format(APP)
    assert probe_nearby_target(nodes(probe)) == (200, 77)
    assert probe_nearby_target(nodes(probe.replace("[24,50]", "[24,5]"))) is None
    assert probe_nearby_target(nodes(probe.replace("[376,105]", "[376,70]"))) is None
    assert probe_nearby_target(nodes(probe + '<node package="com.android.systemui"/>')) is None
    assert probe_viewport(nodes(probe)) == (0, 0, 400, 800)
    assert socket_target(nodes(probe), "1. Permisos de dispositivos cercanos") == (200, 77)
    assert socket_target(nodes(probe.replace("[24,50][376,105]", "[24,730][376,790]")),
                         "1. Permisos de dispositivos cercanos") is None
    assert probe_viewport(nodes(probe + '<node package="com.android.systemui"/>')) is None
    timeline = []
    class FakeSocketPhone:
        def __init__(self, role, prior):
            self.role, self.prior = role, prior
        def log(self):
            return self.prior
        def socket_button(self, text, label):
            timeline.append((self.role, label))
        def observed(self, stage, after, seconds=12):
            timeline.append((self.role, stage, after))
    exercise_secure_rfcomm(FakeSocketPhone("host", ["RFCOMM_OK_HOST"]),
                           FakeSocketPhone("guest", ["RFCOMM_CONNECTED_BONDED"]), publish=False)
    assert timeline == [("host", "rfcomm_listen"), ("host", "RFCOMM_LISTENING", 0),
                        ("guest", "rfcomm_connect"), ("guest", "RFCOMM_CONNECTED_BONDED", 1),
                        ("host", "RFCOMM_ACCEPTED_BONDED", 0), ("guest", "RFCOMM_OK_GUEST", 0),
                        ("host", "RFCOMM_OK_HOST", 1)]
    print("PASS pairing selector, staged traces, probe viewport and safe socket controls")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        selftest()
    elif 2 <= len(sys.argv) <= 5 and not set(sys.argv[2:]) - {"--secure-rfcomm", "--tls-serial", "--native-player"}:
        try:
            exercise(sys.argv[1], "--secure-rfcomm" in sys.argv[2:],
                     "--tls-serial" in sys.argv[2:], "--native-player" in sys.argv[2:])
        except RuntimeError as e:
            sys.exit("INCONCLUSIVE permission/pair lab: " + str(e))
        except (subprocess.SubprocessError, ET.ParseError):
            sys.exit("INCONCLUSIVE permission/pair lab: ADB/UI operation failed")
    else:
        sys.exit("supply explicit disposable SDK adb path or --self-test")
