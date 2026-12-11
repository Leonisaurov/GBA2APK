#!/usr/bin/env python3
"""Offline synthetic-catalog UI check for the exact candidate Player embedded in Maker."""
import argparse
import importlib.util
import os
import re
import struct
import subprocess
import tempfile
import time
import zlib
import xml.etree.ElementTree as ET
from pathlib import Path

spec=importlib.util.spec_from_file_location("player_lab",Path(__file__).with_name("smoke-player-cheats-kvm.py"))
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
CASES={"correct":"QA allowed row","mismatch":"Libretro no encontró una edición que coincida con tu ROM.",
       "missing":"Libretro no tiene catálogo de trucos para esta edición.",
       "unsupported":"El formato de estos códigos no es compatible."}


def build_fixture_tool(args, directory):
    files=lab.ROOT/"player/src/main/java/com/gitsnup/mgbaandroid"
    names=("CheatCatalog","CheatIndex","CheatInput","CheatDiagnostics","LibretroCheatCatalog","LibretroCatalogCache")
    fixture=lab.ROOT/"tests/app/com/gitsnup/mgbaandroid/CheatCatalogUiFixture.java"
    subprocess.run([args.java,"-m","jdk.compiler/com.sun.tools.javac.Main","-d",str(directory),
                    *[str(files/(name+".java")) for name in names],str(fixture)],check=True,timeout=30)


def make_case(args, classes, work, case, index):
    rom=work/"AuthoredCatalogLab.gba"
    buf=bytearray(lab.fixture_rom())
    buf[0xbc]=index
    buf[0xbd]=(-0x19-sum(buf[0xa0:0xbd]))&255
    struct.pack_into("<I",buf,0x1f0,index)
    rom.write_bytes(buf)
    cache=work/"cache"
    record=subprocess.check_output([args.java,"-cp",str(classes),
        "com.gitsnup.mgbaandroid.CheatCatalogUiFixture",str(rom),str(cache),case],text=True,timeout=15).strip()
    assert re.fullmatch(r"catalog-[a-f0-9]{64}", record)
    assert (cache/record).is_file()
    return rom,cache/record


def seed_guest(dev, package, record):
    # Exact disposable Player template is not debuggable; use device-local
    # root on a fresh AOSP userdebug emulator, preserving UID and SELinux labels.
    assert re.fullmatch(r"app\.gbamaker\.game\.g[a-f0-9]{16}",package)
    app=f"/data/user/0/{package}"
    uid=dev.run("shell","stat","-c","%u",app)
    assert re.fullmatch(r"\d+",uid) and int(uid)>=10000
    # Enforce no egress even on an emulator with an unexpected wired/VPN route.
    # Scope the firewall to this generated disposable app, never the host.
    for command in ("iptables","ip6tables"):
        rule=("OUTPUT","-m","owner","--uid-owner",uid,"-j","REJECT")
        dev.run("shell",command,"-I",*rule)
        dev.run("shell",command,"-C",*rule)
    dest=f"{app}/files/libretro-catalog-v1"
    tmp="/data/local/tmp/maker-catalog-seed.bin"
    dev.run("push",str(record),tmp)
    try:
        dev.run("shell",f"mkdir -p {dest} && cp {tmp} {dest}/{record.name} && "
                        f"chown -R {uid}:{uid} {app}/files && restorecon -R {app}/files")
        assert dev.run("shell","stat","-c","%u",f"{dest}/{record.name}")==uid
    finally:
        dev.run("shell","rm","-f",tmp)


def compact_capture(size, density, png):
    # API 35 no longer reports API 28's ViewportInternal/Viewport fields.
    # Cross-check explicit wm overrides with SurfaceFlinger's rotated capture.
    return (lab.window_override(size)==(400,720) and lab.window_override(density,density=True)==160
            and lab.png_viewport(png)==lab.LANDSCAPE)


def check_compact_capture():
    def header(w,h):
        ihdr=b"IHDR"+struct.pack(">IIBBBBB",w,h,8,2,0,0,0)
        return b"\x89PNG\r\n\x1a\n"+struct.pack(">I",13)+ihdr+struct.pack(">I",zlib.crc32(ihdr))
    size="Physical size: 1080x1920\nOverride size: 400x720\n"
    density="Physical density: 420\nOverride density: 160\n"
    assert compact_capture(size,density,header(720,400))
    assert not compact_capture(size,density,header(400,720))
    assert not compact_capture(size,density,header(1920,1080))
    assert not compact_capture(size,density.replace("160","320"),header(720,400))

def catalog_viewport(dev):
    deadline=time.monotonic()+20
    while time.monotonic()<deadline:
        try:
            size=dev.run("shell","wm","size",timeout=5)
            density=dev.run("shell","wm","density",timeout=5)
            capture=subprocess.check_output(dev.cmd+["exec-out","screencap","-p"],timeout=6)
            if compact_capture(size,density,capture):return lab.LANDSCAPE
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ValueError):
            pass
        time.sleep(.25)
    raise AssertionError("Expected API 35 landscape capture at 720×400 and 160 dpi")

class CatalogDevice(lab.PlayerDevice):
    """API 35 startup follows the Link lab, not the API 28 focus parser."""
    def current_focus(self):
        for section in (("windows",),("displays",),()):
            raw=self.lab_output("shell","dumpsys","window",*section) or ""
            observed=lab.focus_marker(raw,self.player)
            if observed!="unavailable":return observed
        return "unavailable"

    def wait_toolbar(self, seconds=75, pause=time.sleep):
        stop=time.monotonic()+seconds
        dismissed=False
        while time.monotonic()<stop:
            focus=self.current_focus()
            try:
                nodes=self.dump()
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                pause(.25)
                continue
            if self.resumed()!="player-direct":
                pause(.25)
                continue
            if focus=="immersive-confirmation":
                prompt=lab.immersive_confirmation(nodes)
                if prompt is not None and not dismissed and self.current_focus()==focus:
                    self.click(prompt)
                    dismissed=True
            elif focus in ("player-direct","player-owned-other-window","unavailable"):
                # A missing WM field is not proof of a wrong window. Require
                # the exact owned, actionable toolbar and the resumed activity.
                node=next((n for n in nodes if self.word("Menú del juego")(n) and lab.actionable(n)),None)
                if node is not None:return node
            pause(.25)
        raise AssertionError("API 35 Player toolbar unavailable; "+self.diagnostic())


def check_startup_guard():
    package="app.gbamaker.game.g0123456789abcdef"
    node=ET.Element("node",{"package":package,"text":"Menú del juego","bounds":"[100,10][148,58]",
                            "enabled":"true","clickable":"true"})
    foreign=ET.Element("node",dict(node.attrib,package="android"))

    class Device(CatalogDevice):
        def __init__(self):
            self.player=package
            self.probes=iter([("launcher",node,"player-direct"),
                              ("unavailable",foreign,"player-direct"),
                              ("unavailable",node,"not-player-direct"),
                              ("unavailable",node,"player-direct")])
            self.dumped=0
        def current_focus(self):
            self.probe=next(self.probes)
            return self.probe[0]
        def dump(self):
            self.dumped+=1
            return [self.probe[1]]
        def resumed(self):return self.probe[2]
        def click(self,_):raise AssertionError("Unsafe startup tap")

    dev=Device()
    assert dev.wait_toolbar(pause=lambda _:None) is node and dev.dumped==4

def shell_identity(dev,root):
    # Android's legacy uiautomator bridge should run as ordinary adb shell.
    # Root lasts only through creation of the per-app sandbox seed/firewall.
    dev.run("root" if root else "unroot")
    dev.run("wait-for-device",timeout=40)
    assert dev.run("shell","id","-u")==("0" if root else "2000")

def assert_case(dev, case):
    dev.screen=catalog_viewport(dev)
    dev.cheat_hub(shortcut=True)
    dev.tap_player("Buscar")
    dev.finds(dev.word("Buscar trucos"),label="provider picker")
    dev.tap_player("Libretro")
    node=dev.finds(lambda n:dev.word(CASES[case])(n) and lab.fully_visible(n),label=case+" status")
    assert lab.rect(node)[3]-lab.rect(node)[1]>=16
    assert not any(dev.word("¿Buscar trucos en Libretro?")(n) for n in dev.dump())
    if case=="correct":
        dev.finds(lambda n:n.get("package")==dev.player and
                  "Formato no admitido: 1" in n.get("text","") and lab.fully_visible(n),
                  label="inline unsupported count beside compatible row")
    else:
        nodes=dev.dump()
        assert not any(dev.word("QA allowed row")(n) or
                       (dev.word("Guardar apagados")(n) and n.get("enabled")=="true") for n in nodes)
    dev.tap_player("Actualizar")
    dev.finds(dev.word("¿Actualizar desde Libretro?"),label="explicit online refresh consent")
    dev.tap_player("Cancelar")
    dev.finds(dev.word(CASES[case]),label="saved catalog after cancelling online refresh")
    print("PASS Android cheat catalog UI "+case,flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test",action="store_true")
    parser.add_argument("--disposable-avd",action="store_true")
    parser.add_argument("--serial")
    parser.add_argument("--maker",type=Path)
    parser.add_argument("--maker-version")
    parser.add_argument("--maker-code",type=int)
    parser.add_argument("--sha256")
    parser.add_argument("--sdk",type=Path,default=os.environ.get("ANDROID_SDK_ROOT"))
    parser.add_argument("--adb",default="adb")
    parser.add_argument("--java",default="java")
    parser.add_argument("--keytool",default="keytool")
    args=parser.parse_args()
    if not args.self_test:
        if not (args.disposable_avd and re.fullmatch(r"emulator-\d+",args.serial or "") and
                args.maker and args.maker_version and args.maker_code and args.sdk and
                re.fullmatch(r"[a-fA-F0-9]{64}",args.sha256 or "")):
            parser.error("Use a fresh AOSP emulator and the candidate Maker version, versionCode and SHA-256.")
        if not os.access("/dev/kvm",os.R_OK|os.W_OK):
            raise RuntimeError("KVM unavailable; Android was not run")
    with tempfile.TemporaryDirectory(prefix="maker-cheat-status-") as temp:
        root=Path(temp)
        classes=root/"fixture-classes";classes.mkdir()
        build_fixture_tool(args,classes)
        packages=set()
        for i,case in enumerate(CASES):
            work=root/case;work.mkdir()
            rom,record=make_case(args,classes,work,case,i)
            assert record.name not in packages;packages.add(record.name)
            if args.self_test:continue
            if i==0:
                lab.VERSIONS[args.maker_version]=args.maker_code
                dev=CatalogDevice(args.adb,args.serial)
                for prop,want in (("ro.kernel.qemu","1"),("ro.build.version.sdk","35"),
                                  ("sys.boot_completed","1"),("ro.debuggable","1")):
                    assert dev.run("shell","getprop",prop)==want
                shell_identity(dev,False)
                dev.run("shell","svc","wifi","disable")
                dev.run("shell","svc","data","disable")
                dev.run("shell","wm","size","400x720")
                dev.run("shell","wm","density","160")
                dev.wake()
            apk,package=lab.pack(args,work,rom)
            if f"package:{package}" in dev.run("shell","pm","list","packages",package).splitlines():
                raise RuntimeError("Use a fresh disposable AVD")
            dev.run("install","--no-streaming",str(apk),timeout=120)
            shell_identity(dev,True)
            try:
                seed_guest(dev,package,record)
            finally:
                shell_identity(dev,False)
            dev.wake()
            dev.open(package)
            assert_case(dev,case)
            dev.run("shell","am","force-stop",package)
    if args.self_test:
        check_compact_capture()
        check_startup_guard()
        print("PASS 4 authored cart/cache states, messages, API35 viewport and toolbar guard; Android not run")


if __name__=="__main__":
    main()
