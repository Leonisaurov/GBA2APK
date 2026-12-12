#!/usr/bin/env python3
"""Source-exact Maker 0.1.34: regenerate and replace Player without losing state."""
import argparse
import subprocess
from shlex import quote
import hashlib
import os
import re
import struct
import time
import xml.etree.ElementTree as ET
import tempfile
import zipfile
from pathlib import Path

from importlib.util import module_from_spec, spec_from_file_location


def load(name, filename):
    spec = spec_from_file_location(name, Path(__file__).with_name(filename))
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


history = load("history", "smoke-maker-history-cover.py")
resume = load("resume", "smoke-player-resume-kvm.py")
catalog = load("catalog", "smoke-player-cheat-catalog-kvm.py")
retail = load("retail", "smoke-maker-retail-cover-kvm.py")
battery = resume.battery
PRODUCTION_CERT = "001af7901ae175352ee125888c7d1d2019d3940ef8dc1aa30d89b35d8d209287"
VERSION = ("35", "0.1.34")
GAME = r"app\.gbamaker\.game\.g[0-9a-f]{16}"


def arm_branch(origin, target, link=False):
    assert origin % 4 == target % 4 == 0
    offset = (target - origin - 8) // 4
    assert -(1 << 23) <= offset < 1 << 23
    return (0xeb000000 if link else 0xea000000) | (offset & 0xffffff)


def fixture():
    # Exactly once, A triggers both the original blue transition and two
    # battery writes. A cold boot displays red and cannot recreate these bytes.
    rom = bytearray(resume.fixture_rom())
    struct.pack_into("<I", rom, 0xec, arm_branch(0xec, 0x160, True))
    struct.pack_into("<7I", rom, 0x160,
                     0xe59f7010, 0xe3a0106b, 0xe5c71008, 0xe3a010a4,
                     0xe5c7100f, arm_branch(0x174, 0xf4), 0x0e000000)
    rom[0xac:0xb0] = b"QACH"  # Exact opt-in for the existing authored cache tool.
    rom[0xbd] = (-sum(rom[0xa0:0xbd]) - 0x19) & 255
    rom[0x1a0:0x1a9] = b"SRAM_V113"
    return bytes(rom)


class Player(resume.Device):
    def current_focus(self):
        focus = catalog.CatalogDevice.current_focus(self)
        if focus == "unavailable" and self.resumed() == "player-direct":
            return "player-direct"
        return focus
    wait_toolbar = catalog.CatalogDevice.wait_toolbar
    submit_android28_save = retail.Device.submit_android28_save


MAKER_ACTIVITY = re.compile(r"(?:^|[\s{])" + re.escape(history.MAKER) + r"/(?:"
                            + re.escape(history.MAKER) + r")?\.MakerActivity(?=[\s}]|$)")


def window_owner(snapshots, activity):
    for snapshot in snapshots:
        values = [v for v in re.findall(r"(?m)^\s*mCurrentFocus\s*=\s*(.+)$", snapshot)
                  if v.strip() != "null"]
        if not values:
            continue
        # Reject a visible foreign or ambiguous foreground; don't use a
        # resumed record to override an explicitly focused dialog/app.
        return "maker-window" if len(values) == 1 and MAKER_ACTIVITY.search(values[0]) else "other-window"
    top = re.findall(r"(?m)^\s*topResumedActivity\s*[:=]\s*(.+)$", activity)
    top = [value for value in top if value.strip() != "null"]
    if not top:
        top = re.findall(r"(?m)^\s*mResumedActivity\s*[:=]\s*(.+)$", activity)
        top = [value for value in top if value.strip() != "null"]
    return "maker-resumed" if len(top) == 1 and MAKER_ACTIVITY.search(top[0]) else "unverified"


def row_seen(tree, title, package, action):
    maker = [n for n in tree.iter("node") if n.get("package") == history.MAKER]
    texts = [n.get("text") for n in maker]
    buttons = [n for n in maker if n.get("content-desc") == f"{action}: {title}"]
    return (("home" if any(t in ("GBA2APK Maker", "Juegos anteriores") for t in texts) else "no-home"),
            f"title={texts.count(title)}", f"package={texts.count(package)}",
            f"action={len(buttons)}", f"enabled={sum(n.get('enabled') == 'true' for n in buttons)}",
            "empty-history" if "Todavía no hay juegos en el historial." in texts else "no-empty-marker")


class Maker(history.Device):
    # API35 picker behavior already exercised by the isolated battery lab.
    submit_android28_save = retail.Device.submit_android28_save

    def history_foreground(self):
        def probe(*command):
            try:
                return self.run("shell", "dumpsys", *command, timeout=5)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                return ""
        snapshots = []
        for section in (("windows",), ("displays",), ()):
            snapshots.append(probe("window", *section))
            owner = window_owner(snapshots, "")
            if owner != "unverified":
                return owner
        return window_owner(snapshots, probe("activity", "activities"))

    def cold_history(self, title, package):
        # Reopen from a fresh Maker process, like the green history check.
        # Changing the game viewport never defines Maker's portrait gesture.
        maker = history.MAKER
        self.run("shell", "am", "force-stop", maker, timeout=15)
        self.wait_process(stopped=True)
        self.run("shell", "wm", "size", "400x820")
        self.screen = (400, 820)
        start = self.run("shell", "am", "start", "-W", "-n", f"{maker}/{maker}.MakerActivity", timeout=35)
        assert re.search(r"(?m)^Status:\s*ok\s*$", start), "Cold Maker launch not acknowledged"
        self.wait_process()
        print("PASS cold Maker launch acknowledged before history selection", flush=True)
        action = "Regenerar APK"
        until = time.monotonic() + 65
        attempts = moves = 0
        observed = set()
        while time.monotonic() < until:
            try:
                owner = self.history_foreground()
                observed.add(owner)
                if owner not in ("maker-window", "maker-resumed"):
                    time.sleep(.35)
                    continue
                tree = self.fresh_ui_tree("/data/local/tmp/maker-combined-history.xml")
                attempts += 1
                state = row_seen(tree, title, package, action)
                observed.add(" ".join(state))
                node = history.history_action(tree, title, package, action)
                # Even the resumed fallback needs the exact unique title,
                # package and button in one tile of the fresh Maker XML.
                if node is not None and self.history_foreground() in ("maker-window", "maker-resumed"):
                    print(f"PASS same Maker history tile has exact title, package and enabled regenerate action ({owner})", flush=True)
                    return node
                if state[0] == "home" and attempts % 2 == 0:
                    # Begin near the leading edge to scroll Maker's outer
                    # page, not the nested History scroller.
                    downward = moves % 6 < 4
                    y0, y1 = (670, 280) if downward else (280, 670)
                    self.run("shell", "input", "swipe", "50", str(y0), "50", str(y1), "270", timeout=8)
                    moves += 1
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
                observed.add("ui-probe-unavailable")
            time.sleep(.35)
        raise AssertionError("History exact-row witness unavailable: " + "; ".join(sorted(observed)))


def app_identity(args, apk, pattern):
    pkg, code, version, labels, _ = history.app_identity(args.aapt2, apk)
    cert = history.app_signer(args.apksigner, apk)
    assert re.fullmatch(pattern, pkg) and (code, version) == VERSION and len(labels) == 1
    assert cert != PRODUCTION_CERT
    return pkg, labels[0], cert


def uid(d, package):
    text = d.run("shell", "pm", "list", "packages", "-U", package)
    found = re.findall(r"^package:" + re.escape(package) + r" uid:([0-9]+)$", text, re.M)
    assert len(found) == 1
    return found[0]


FIXTURE_EDITION = "QA Catalog (Spain)"
FIXTURE_REV = "0123456789abcdef0123456789abcdef01234567"
FIXTURE_SOURCE = "https://github.com/libretro/libretro-database/tree/" + FIXTURE_REV


def source_dialog(nodes, package):
    # Trust only text and controls owned by this generated fixture Player.
    # Requiring the exact expected host/path and edition prevents any
    # masked/stale compatibility popup from satisfying the receipt.
    ui = [n for n in nodes if n.get("package") == package and resume.lab.fully_visible(n)]
    labels = [(n.get("text") or "").strip().casefold() for n in ui]
    if labels.count("fuente · libretro") != 1:
        return False
    fields = "Libretro · " + FIXTURE_EDITION + "\nLibretro Database\n" + FIXTURE_SOURCE
    body = [n for n in ui if (n.get("text") or "").splitlines()[:3] == fields.splitlines()]
    buttons = [n for n in ui if (n.get("text") or "").strip().casefold() == "abrir fuente"
               and resume.lab.actionable(n)]
    return len(body) == 1 and len(buttons) == 1


def run(args):
    assert re.fullmatch(r"emulator-\d+", args.serial or "") and os.access("/dev/kvm", os.R_OK | os.W_OK)
    assert hashlib.sha256(args.maker.read_bytes()).hexdigest() == args.sha256
    bt = args.sdk / "build-tools/35.0.0"
    args.aapt2, args.apksigner = str(bt / "aapt2"), str(bt / "apksigner")
    maker, _, maker_cert = app_identity(args, args.maker, re.escape(history.MAKER))
    ui = Maker(args.adb, args.serial)
    for prop, value in (("ro.kernel.qemu", "1"), ("ro.debuggable", "1"),
                        ("ro.build.version.sdk", "35"), ("sys.boot_completed", "1")):
        assert ui.run("shell", "getprop", prop) == value
    assert ui.run("shell", "id", "-u") == "2000"
    ui.run("shell", "svc", "wifi", "disable")
    ui.run("shell", "svc", "data", "disable")
    ui.run("shell", "wm", "size", "400x820")
    ui.run("shell", "wm", "density", "160")
    ui.screen = (400, 820)
    ui.run("shell", "input", "keyevent", "224")
    ui.run("shell", "wm", "dismiss-keyguard")
    assert f"package:{maker}" not in ui.run("shell", "pm", "list", "packages", maker).splitlines()
    assert not re.search(r"^package:" + GAME + "$",
                         ui.run("shell", "pm", "list", "packages", "app.gbamaker.game"), re.M)
    with tempfile.TemporaryDirectory(prefix="maker-combined-upgrade-") as temp:
        work = Path(temp)
        rom = work / "Combined Saves Fixture.gba"
        data = fixture()
        rom.write_bytes(data)
        retail.deliver_rom(ui, rom)
        # The fixture crosses Downloads as ordinary shell; privileged
        # synthetic state attestation starts only afterward.
        ui.run("root", timeout=12)
        ui.run("wait-for-device", timeout=20)
        assert ui.run("shell", "id", "-u") == "0"
        ui.run("install", "--no-streaming", str(args.maker), timeout=120)
        ui.open_maker()
        history.cover.import_fixture(ui, rom.name)
        first = work / "original.apk"
        history.build_and_export(ui, first)
        pkg, title, signer = app_identity(args, first, GAME)
        assert signer != maker_cert
        assert pkg == "app.gbamaker.game.g" + hashlib.sha256(data).hexdigest()[:16]
        with zipfile.ZipFile(first) as z:
            assert z.read("assets/game.gba") == data
        ui.run("install", "--no-streaming", str(first), timeout=120)
        old_uid = uid(ui, pkg)
        d = Player(args.adb, args.serial)
        d.run("shell", "wm", "size", "400x720")
        ui.screen = (400, 720)
        d.open(pkg)
        d.screen = catalog.catalog_viewport(d)
        d.wait_toolbar()
        d.expect_phase("red")
        assert d.state_fingerprint("quick") is None and not d.output_names()
        d.run("shell", "input", "keyevent", "KEYCODE_X")
        d.expect_phase("blue")
        d.saves()
        d.save_action("Guardar rápido")
        saved = d.await_state("quick", None, 20)
        # CompactPlayerDialog dismisses Partidas before Guardar rápido runs.
        # Observe the game surface; sending Back here exits the Player.
        d.wait_toolbar()
        print("PASS quick-save returned to the same Player toolbar", flush=True)
        # Observe battery state through normal export, then remove only the
        # authored output before replacing the APK.
        name = export(d, work)
        d.run("shell", "rm", "--", quote("/sdcard/Download/" + name))
        assert not d.output_names()
        original_pid = d.wait_processes("new")
        d.run("shell", "am", "force-stop", pkg, timeout=15)
        d.wait_processes("stopped")
        seed_cache(args, d, pkg, rom, work)
        rebuilt = work / "regenerated.apk"
        # AOSP35 Catalog uses ordinary shell for UIAutomator after the
        # narrow, synthetic cache seed. Restore root only for state reads.
        catalog.shell_identity(ui, False)
        try:
            ui.click(ui.cold_history(title, pkg))
            ui.exported(rebuilt)
        finally:
            catalog.shell_identity(ui, True)
        assert app_identity(args, rebuilt, GAME) == (pkg, title, signer)
        with zipfile.ZipFile(rebuilt) as z:
            assert z.read("assets/game.gba") == data
        assert "Success" in d.run("install", "-r", "--no-streaming", str(rebuilt), timeout=120)
        d.wait_processes("stopped")
        assert uid(d, pkg) == old_uid
        assert d.state_fingerprint("quick") == saved, "Quick state changed before the regenerated Player started"
        d.run("shell", "wm", "size", "400x720")
        d.wake()
        d.open(pkg)
        d.wait_processes("new", original_pid)
        d.screen = catalog.catalog_viewport(d)
        d.expect_phase("blue")
        assert not d.output_names()
        assert export(d, work) == name
        print("PASS real Player retained both save formats after Maker history regeneration", flush=True)
        d.cheat_hub(shortcut=True)
        d.tap_player("Buscar")
        d.finds(d.word("Buscar trucos"), label="provider picker after regeneration")
        d.tap_player("Libretro")
        d.finds(lambda n: (d.word("QA allowed row")(n) or d.word("¿Buscar trucos en Libretro?")(n))
                           and resume.lab.fully_visible(n), label="cached exact cheat edition or erroneous consent")
        nodes = d.dump()
        assert any(d.word("QA allowed row")(n) and resume.lab.fully_visible(n) for n in nodes)
        assert not any(d.word("¿Buscar trucos en Libretro?")(n) for n in nodes)
        d.click(d.finds(lambda n: (d.word("Detalles de compatibilidad")(n) or d.word("Fuente y licencia")(n))
                        and resume.lab.actionable(n), label="owned catalog information control"))
        d.finds(lambda n: d.word("Compatibilidad de códigos")(n) or d.word("Fuente · Libretro")(n),
                label="owned Info or source dialog")
        if not source_dialog(d.dump(), pkg):
            d.tap_player("Fuente")
        d.finds(lambda n: d.word("Abrir fuente")(n) and resume.lab.actionable(n),
                label="offline source action without launching a browser")
        assert d.resumed() == "player-direct" and source_dialog(d.dump(), pkg)
        assert d.state_fingerprint("quick") == saved, "Opening source changed quick state"
        # Keep Android offline; never click Abrir fuente. Re-open the exact
        # Player and verify both real saves again through the original routes.
        d.run("shell", "rm", "--", quote("/sdcard/Download/" + name))
        d.run("shell", "am", "force-stop", pkg, timeout=15)
        d.wait_processes("stopped")
        d.open(pkg)
        d.wait_toolbar()
        d.expect_phase("blue")
        assert d.state_fingerprint("quick") == saved and not d.output_names()
        assert export(d, work) == name
        print("MAKER_CATALOG_SOURCE_OFFLINE_OK: edition and exact registered revision; source never opened externally; quick and battery unchanged", flush=True)
        print("MAKER_COMBINED_REGENERATE_RETAIN_OK: history, in-place Player, blue quick-resume, exact 32768-byte SRAM and cached Libretro without network consent", flush=True)


def seed_cache(args, dev, package, rom, work):
    classes = work / "class-cache-fixture"
    classes.mkdir()
    catalog.build_fixture_tool(args, classes)
    cache = work / "authored-cache"
    record = subprocess.check_output(
        [args.java, "-cp", str(classes), "com.gitsnup.mgbaandroid.CheatCatalogUiFixture",
         str(rom), str(cache), "correct"], text=True, timeout=15).strip()
    assert re.fullmatch(r"catalog-[a-f0-9]{64}", record)
    assert (cache / record).is_file()
    # This existing fixture helper prohibits outgoing traffic for the exact
    # Player UID, which also survives verify+install -r. No live lookup runs.
    catalog.seed_guest(dev, package, cache / record)


def export(d, work):
    name = d.open_export()
    d.downloads()
    d.finds(lambda n: d.is_title_editor(n) and n.get("text") == name,
            label="synthetic battery name in DocumentsUI")
    d.submit_android28_save()
    d.verify_export(name, work)
    d.wait_toolbar()
    return name


def self_test():
    history.self_test()
    resume.self_test()
    battery.self_test()
    rom = fixture()
    original = resume.fixture_rom()
    assert len(rom) == 512 and rom[:0xac] == original[:0xac] and rom[0xf0:0x160] == original[0xf0:0x160]
    assert rom[0xac:0xb0] == b"QACH" and rom[0xc0:0xec] == original[0xc0:0xec]
    assert (sum(rom[0xa0:0xbe]) + 0x19) % 256 == 0
    assert struct.unpack_from("<I", rom, 0xec)[0] == 0xeb00001b
    assert struct.unpack_from("<I", rom, 0x174)[0] == 0xeaffffde
    assert rom.count(b"SRAM_V113") == 1
    component = history.MAKER + "/.MakerActivity"
    activity = f"topResumedActivity=ActivityRecord{{abc u0 {component} t1}}"
    assert window_owner(("mCurrentFocus=null", f"mCurrentFocus=Window{{ab u0 {component}}}"), "") == "maker-window"
    assert window_owner(("mCurrentFocus=null", ""), activity) == "maker-resumed"
    assert window_owner(("mCurrentFocus=Window{ab u0 com.android.documentsui/.Files}",), activity) == "other-window"
    assert window_owner((), activity + "\n" + activity) == "unverified"
    assert window_owner((), activity.replace(".MakerActivity", ".OtherActivity")) == "unverified"
    def sample(t, p, desc):
        m = history.MAKER
        return (f'<node package="{m}"><node package="{m}" text="{t}"/><node package="{m}" text="{p}"/>'
                f'<node package="{m}" class="android.widget.ImageButton" enabled="true" clickable="true" '
                f'bounds="[10,10][60,60]" content-desc="{desc}"/></node>')
    game, pkg, action = "Combined", "app.gbamaker.game.g0123456789abcdef", "Regenerar APK"
    desc = f"{action}: {game}"
    good = ET.fromstring("<hierarchy>" + sample(game, pkg, desc) + "</hierarchy>")
    assert history.history_action(good, game, pkg, action) is not None
    split = ET.fromstring("<hierarchy>" + sample(game, "wrong", desc) + sample("wrong", pkg, "wrong") + "</hierarchy>")
    assert history.history_action(split, game, pkg, action) is None
    assert row_seen(split, game, pkg, action)[1:4] == ("title=1", "package=1", "action=1")
    def attribution_node(text, owner=pkg, **extra):
        return ET.Element("node", dict(package=owner, text=text, bounds="[35,50][680,110]", **extra))
    source = [
        attribution_node("Fuente · Libretro"),
        attribution_node("Libretro · " + FIXTURE_EDITION + "\nLibretro Database\n" + FIXTURE_SOURCE + "\nhttps://creativecommons.org/licenses/by-sa/4.0/"),
        attribution_node("ABRIR FUENTE", clickable="true", enabled="true"),
    ]
    assert source_dialog(source, pkg)
    assert not source_dialog(source[:-1], pkg)
    assert not source_dialog(source + source, pkg)
    assert not source_dialog([source[0], source[1], attribution_node("Abrir fuente", "android", clickable="true", enabled="true")], pkg)
    assert not source_dialog([source[0], attribution_node(source[1].get("text").replace("/tree/", "/blob/")), source[2]], pkg)
    assert not source_dialog([source[0], attribution_node(source[1].get("text").replace("(Spain)", "(USA)")), source[2]], pkg)
    print("PASS combined fixture, exact cold/quick branch, authored SRAM oracle and six source dialog controls; no Android ran")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--maker", type=Path)
    p.add_argument("--sha256")
    p.add_argument("--sdk", type=Path)
    p.add_argument("--serial")
    p.add_argument("--adb", default="adb")
    p.add_argument("--java", default="java")
    opts = p.parse_args()
    if opts.self_test:
        self_test()
    elif opts.maker and opts.sdk and re.fullmatch(r"[a-f0-9]{64}", opts.sha256 or ""):
        run(opts)
    else:
        p.error("Use --self-test or supply an exact Maker, SHA, SDK and separate emulator")
