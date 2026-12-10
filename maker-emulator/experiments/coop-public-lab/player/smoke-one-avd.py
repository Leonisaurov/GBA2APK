#!/usr/bin/env python3
"""Sequential actual Maker exports -> Player boot/Co-op menu on one offline Android 35."""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import sys
import tempfile

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
import smoke

player=smoke.module("player_consent",HERE/"check-player-ui.py")


def run(args):
    assert args.disposable_avd and re.fullmatch(r"emulator-\d+",args.serial)
    assert re.fullmatch(r"[0-9a-f]{64}",args.sha256)
    assert hashlib.sha256(args.apk.read_bytes()).hexdigest()==args.sha256
    sdk=args.sdk
    adb=str(sdk/"platform-tools/adb")
    signer=str(sdk/"build-tools/35.0.0/apksigner")
    subprocess.run([signer,"verify",str(args.apk)],check=True,timeout=30)
    retail=smoke.module("retail",smoke.ROOT/"scripts/smoke-maker-retail-cover-kvm.py")
    browser=retail.Device(adb,args.serial)
    for prop,value in (("ro.kernel.qemu","1"),("ro.build.version.sdk","35"),("sys.boot_completed","1")):
        assert browser.run("shell","getprop",prop)==value
    assert not browser.run("shell","pm","list","packages",retail.MAKER)
    for radio in ("wifi","data"):browser.run("shell","svc",radio,"disable")
    browser.run("shell","wm","size","400x720")
    browser.run("shell","wm","density","160")
    browser.screen=(400,720)
    target=(args.inputs/"expected.rom").read_bytes()
    assert len(target)==16*1024*1024
    expected=(args.inputs/"expected.profile").read_bytes()
    cart=args.inputs/"CoopLabCart.gba"
    patches=[args.inputs/name for name in ("CoopLabPlain.bps","CoopLabSigned.bps")]
    for f in [cart,*patches]:retail.deliver_rom(browser,f)
    browser.run("install","--no-streaming",str(args.apk),timeout=100)
    with tempfile.TemporaryDirectory(prefix="coop-one-avd.") as temp:
        work=Path(temp)
        guest=player.lab.Device(adb,args.serial,work)
        for i,bps in enumerate(patches):
            browser.run("shell","am","force-stop",retail.MAKER)
            browser.open_maker()
            browser.tap("Elegir ROM + parche BPS/UPS")
            browser.click(browser.downloads(fixture_name=cart.name))
            browser.click(browser.downloads(fixture_name=bps.name))
            browser.see("Personalizar juego")
            if i:browser.see("Parche cooperativo compatible",scroll=True)
            browser.tap("Crear APK")
            apk=work/f"case{i}.apk"
            browser.exported(apk)
            smoke.verify_export(apk,target,expected if i else None)
            app=player.package(sdk,apk)
            player.install(guest,app,apk,0)
            player.menus(guest,app,bool(i))
            guest.run("uninstall",app,seconds=18)
            apk.unlink()
            print("PASS one offline API35 AVD: "+
                  ("signed 16 MiB Player boot, Co-op opt-in only" if i else "plain 16 MiB Player boot, no Co-op"),flush=True)
    print("NOT TESTED transport, other AVD, in-game identity or commercial ROM",flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--disposable-avd",action="store_true")
    for name in ("apk","sdk","inputs"):p.add_argument("--"+name,required=True,type=Path)
    for name in ("serial","sha256"):p.add_argument("--"+name,required=True)
    run(p.parse_args())
