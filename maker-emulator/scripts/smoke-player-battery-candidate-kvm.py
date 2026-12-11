#!/usr/bin/env python3
"""Candidate battery export through Maker and AOSP 35 DocumentsUI."""
import argparse
import hashlib
import io
import re
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path

HERE=Path(__file__).resolve().parent

def load(name,path):
    spec=spec_from_file_location(name,HERE/path)
    module=module_from_spec(spec);spec.loader.exec_module(module)
    return module

old=load("battery_release_lab","smoke-player-battery-kvm.py")
catalog=load("aosp35_lab","smoke-player-cheat-catalog-kvm.py")
retail=load("maker_picker_lab","smoke-maker-retail-cover-kvm.py")
PROD="001af7901ae175352ee125888c7d1d2019d3940ef8dc1aa30d89b35d8d209287"

def sha(data):return hashlib.sha256(data).hexdigest()

def certificate(bt,apk,package):
    raw=subprocess.check_output([str(bt/"apksigner"),"verify","--verbose","--print-certs",str(apk)],text=True,timeout=30)
    found=re.findall(r"(?im)^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$",raw)
    assert len(found)==1 and found[0].lower()!=PROD
    assert "Verified using v2 scheme (APK Signature Scheme v2): true" in raw
    manifest=subprocess.check_output([str(bt/"aapt2"),"dump","badging",str(apk)],text=True,timeout=30)
    assert f"package: name='{package}' versionCode='35' versionName='0.1.34'" in manifest
    return found[0].lower()

def native_hashes(z):
    result={}
    for abi,machine in (("arm64-v8a",183),("x86_64",62)):
        path=f"lib/{abi}/libmain.so"
        assert z.namelist().count(path)==1
        image=z.read(path)
        assert image[:7]==b"\x7fELF\x02\x01\x01" and int.from_bytes(image[18:20],"little")==machine
        result[abi]=sha(image)
    assert len(set(result.values()))==2
    return result

class Device(old.Device,catalog.CatalogDevice):
    current_focus=catalog.CatalogDevice.current_focus
    wait_toolbar=catalog.CatalogDevice.wait_toolbar
    submit_android28_save=retail.Device.submit_android28_save

    def cancel_surface(self):
        nodes=self.dump()
        focus=self.current_focus()
        if focus=="documentsui" and any(self.is_title_editor(n) and old.SAFE_NAME.fullmatch(n.get("text",""))
                                        for n in nodes):
            return "picker"
        if (focus in ("player-direct","player-owned-other-window","unavailable") and self.resumed()=="player-direct"
                and any(self.word("Menú del juego")(n) and old.lab.actionable(n) for n in nodes)):
            return "player"
        return "transition"

    def cancel_export(self):
        # API35 does not always expose the IME field used by the API28
        # harness. Back may hide the keyboard first or close DocumentsUI at
        # once. Never send a second Back on a Player or an unowned surface.
        cancel_owned_picker(self.cancel_surface,self.back)
        self.wait_toolbar()

def cancel_owned_picker(surface,back,pause=time.sleep,clock=time.monotonic):
    stop=clock()+30
    backs=0
    picker_streak=0
    while clock()<stop:
        try:kind=surface()
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):kind="transition"
        if kind=="player":
            if backs:return
            raise AssertionError("Expected DocumentsUI before cancellation")
        picker_streak=picker_streak+1 if kind=="picker" else 0
        if picker_streak>=2 and backs<2:
            back()
            backs+=1
            picker_streak=0
            pause(.75)
        else:pause(.25)
    raise AssertionError(f"Did not reach the owned Player after {backs} picker backs")

def run(args):
    import os
    assert os.access("/dev/kvm",os.R_OK|os.W_OK) and re.fullmatch(r"emulator-\d+",args.serial or "")
    android=retail.Device(args.adb,args.serial)
    bt=args.sdk/"build-tools/35.0.0"
    assert sha(args.maker.read_bytes())==args.sha256
    maker_cert=certificate(bt,args.maker,retail.MAKER)
    with zipfile.ZipFile(args.maker) as outer, zipfile.ZipFile(io.BytesIO(outer.read("assets/player.apk"))) as player:
        expected=native_hashes(player)
    for prop,value in (("ro.kernel.qemu","1"),("ro.build.version.sdk","35"),
                       ("ro.debuggable","1"),("sys.boot_completed","1")):
        assert android.run("shell","getprop",prop)==value
    assert f"package:{retail.MAKER}" not in android.run("shell","pm","list","packages",retail.MAKER).splitlines()
    android.run("shell","svc","wifi","disable");android.run("shell","svc","data","disable")
    android.run("shell","wm","size","400x820");android.run("shell","wm","density","160");android.screen=(400,820)
    android.run("shell","input","keyevent","224");android.run("shell","wm","dismiss-keyguard")
    with tempfile.TemporaryDirectory(prefix="maker-authored-battery-") as temp:
        work=Path(temp)
        rom=work/"Synthetic SRAM.gba"; rom.write_bytes(old.fixture_rom())
        retail.deliver_rom(android,rom)
        android.run("install","--no-streaming",str(args.maker),timeout=120)
        android.open_maker();retail.cover.import_fixture(android,rom.name)
        android.tap("Crear APK",scroll=True)
        exported=work/"synthetic-sram-player.apk";android.exported(exported)
        package="app.gbamaker.game.g"+sha(rom.read_bytes())[:16]
        assert certificate(bt,exported,package)!=maker_cert, "expected separate guest AndroidKeyStore signer"
        with zipfile.ZipFile(exported) as apk:
            assert native_hashes(apk)==expected and apk.read("assets/game.gba")==rom.read_bytes()
        android.run("install","--no-streaming",str(exported),timeout=120)
        print("PASS actual Maker exported the authored Player via AOSP DocumentsUI",flush=True)
        dev=Device(args.adb,args.serial)
        dev.run("shell","wm","size","400x720");dev.wake()
        assert not dev.output_names(),"Use a clean disposable Downloads folder"
        dev.open(package);dev.screen=catalog.catalog_viewport(dev);dev.frame()
        original=dev.open_export()
        dev.cancel_export()
        assert not dev.output_names(),"Cancelling created an unexpected .sav"
        assert dev.open_export()==original,"Default name changed after cancel"
        dev.downloads()
        dev.finds(lambda n:dev.is_title_editor(n) and n.get("text")==original,
                  label="candidate .sav filename in real DocumentsUI")
        dev.submit_android28_save()
        dev.verify_export(original,work)
        dev.wait_toolbar()
        print("MAKER_PLAYER_BATTERY_CANDIDATE_SAF_OK: cancel produced no file; one exact 32768-byte .sav",flush=True)

def self_test():
    old.self_test()
    catalog.check_compact_capture()
    catalog.check_startup_guard()
    assert Device.current_focus is catalog.CatalogDevice.current_focus
    assert Device.submit_android28_save is retail.Device.submit_android28_save
    def check_cancel(sequence,need,should_pass):
        states=iter(sequence)
        now=[0]
        backs=[]
        try:
            cancel_owned_picker(lambda:next(states,"transition"),lambda:backs.append(now[0]),
                pause=lambda dt:now.__setitem__(0,now[0]+dt),clock=lambda:now[0])
        except AssertionError:
            assert not should_pass
        else:assert should_pass
        assert len(backs)==need
    check_cancel(["picker","picker","transition","player"],1,True)
    check_cancel(["picker","picker","transition","picker","picker","player"],2,True)
    check_cancel(["picker","picker","transition","picker","transition","player"],1,True)
    check_cancel(["transition","player"],0,False)
    check_cancel(["transition"],0,False)
    check_cancel(["picker"]*12,2,False)
    print("PASS generation-side reuse guards and API35 chooser; Android not run")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--maker",type=Path);p.add_argument("--sha256")
    p.add_argument("--sdk",type=Path);p.add_argument("--serial");p.add_argument("--adb",default="adb")
    args=p.parse_args()
    if args.self_test:self_test()
    elif args.maker and args.sdk and re.fullmatch(r"[a-f0-9]{64}",args.sha256 or ""):run(args)
    else:p.error("Need complete disposable AOSP build inputs")
