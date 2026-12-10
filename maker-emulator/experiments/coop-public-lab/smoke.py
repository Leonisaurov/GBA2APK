#!/usr/bin/env python3
"""Maker's actual SAF ROM+BPS flow, synthetic assets only, no runtimes/network transfers."""
import argparse
import base64
import hashlib
import importlib.util
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

import fixtures

ROOT=Path(__file__).resolve().parents[2]
TRUST=Path("maker-emulator/shared/src/main/java/com/gba2apk/coop/CoopTrust.java")
PIN=re.compile(r'(private static final String SPKI=")([a-fA-F0-9]{182})(";)')


def stage(source,dest,inputs):
    if source.resolve()==dest.resolve() or dest.exists():raise AssertionError("expected a new stage")
    pin=base64.b64decode((inputs/"lab-spki.b64").read_bytes(),validate=True).hex()
    assert len(pin)==182
    revision=subprocess.check_output(["git","-C",str(source),"rev-parse","HEAD"],text=True).strip()
    if not re.fullmatch(r"[0-9a-f]{40}",revision):raise AssertionError("expected committed source")
    dest.mkdir(mode=0o700)
    archive=subprocess.Popen(["git","-C",str(source),"archive",revision,"maker-emulator"],stdout=subprocess.PIPE)
    try:subprocess.run(["tar","-x","-C",str(dest)],stdin=archive.stdout,check=True)
    finally:archive.stdout.close()
    if archive.wait()!=0:raise AssertionError("git archive failed")
    path=dest/TRUST
    old=path.read_text()
    replaced,count=PIN.subn(lambda m:m[1]+pin+m[3],old)
    if count!=1 or old==replaced:raise AssertionError("expected one exact, different Maker co-op trust pin")
    path.write_text(replaced)
    print("PASS isolated commit archive: exactly one trust literal replaced; neither production checkout nor private keys used")


def module(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def verify_export(path,target,profile):
    with zipfile.ZipFile(path) as apk:
        names=apk.namelist()
        if names.count("assets/game.gba")!=1 or apk.read("assets/game.gba")!=target:
            raise AssertionError("exported GBA is not the exact synthetic BPS result")
        count=names.count(fixtures.PROFILE)
        if profile is None:
            if count:raise AssertionError("plain BPS unexpectedly enabled co-op")
        elif count!=1 or apk.read(fixtures.PROFILE)!=profile:
            raise AssertionError("signed profile missing or differs from exact admitted record")
        if any(n.lower().endswith((".bps",".ips",".ups",".p12",".jks",".pem",".key")) for n in names):
            raise AssertionError("generated Player contains patch or signing material")


def run(args):
    assert args.disposable_avd and re.fullmatch(r"emulator-\d+",args.serial)
    assert re.fullmatch("[0-9a-f]{64}",args.sha256) and hashlib.sha256(args.apk.read_bytes()).hexdigest()==args.sha256
    sdk=args.sdk
    adb=str(sdk/"platform-tools/adb")
    tools=sdk/"build-tools/35.0.0"
    signer=str(tools/"apksigner")
    subprocess.run([signer,"verify",str(args.apk)],check=True)
    retail=module("retail",ROOT/"scripts/smoke-maker-retail-cover-kvm.py")
    d=retail.Device(adb,args.serial)
    assert d.run("shell","getprop","ro.kernel.qemu")=="1"
    assert d.run("shell","getprop","ro.build.version.sdk")=="35"
    assert d.run("shell","getprop","sys.boot_completed")=="1"
    assert not d.run("shell","pm","list","packages",retail.MAKER)
    d.run("shell","svc","wifi","disable")
    d.run("shell","svc","data","disable")
    d.run("shell","wm","size","400x720")
    d.run("shell","wm","density","160")
    d.screen=(400,720)
    rom=args.inputs/"CoopLabCart.gba"
    patches=[args.inputs/name for name in ("CoopLabPlain.bps","CoopLabSigned.bps")]
    for f in [rom,*patches]:retail.deliver_rom(d,f)
    d.run("install","--no-streaming",str(args.apk),timeout=100)
    with tempfile.TemporaryDirectory(prefix="coop-exports.") as temp:
        for i,patch in enumerate(patches):
            d.run("shell","am","force-stop",retail.MAKER)
            d.open_maker()
            d.tap("Elegir ROM + parche BPS/UPS")
            d.click(d.downloads(fixture_name=rom.name))
            d.click(d.downloads(fixture_name=patch.name))
            d.see("Personalizar juego")
            if i:d.see("Parche cooperativo compatible",scroll=True)
            elif any(retail.cover.fold(n.get("text",""))==retail.cover.fold("Parche cooperativo compatible") and
                     n.get("package")==retail.MAKER for n in d.dump()):
                raise AssertionError("plain patch displayed a co-op badge")
            d.tap("Crear APK")
            apk=Path(temp)/f"case{i}.apk"
            d.exported(apk)
            subprocess.run([signer,"verify",str(apk)],check=True)
            verify_export(apk,(args.inputs/"expected.rom").read_bytes(),
                          (args.inputs/"expected.profile").read_bytes() if i else None)
            print("PASS Android SAF import, patch and signed export: "+("exact co-op profile" if i else "plain BPS, no profile"),flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--stage",type=Path,nargs=2)
    p.add_argument("--inputs",type=Path,required=True)
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--serial")
    p.add_argument("--apk",type=Path)
    p.add_argument("--sha256")
    p.add_argument("--sdk",type=Path)
    args=p.parse_args()
    if args.stage:stage(*args.stage,args.inputs)
    else:run(args)
