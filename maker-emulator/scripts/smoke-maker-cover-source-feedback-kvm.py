#!/usr/bin/env python3
"""Synthetic-only cover-provider outage through the real Maker Android picker."""
import argparse
import hashlib
import io
import json
import os
import re
import struct
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec

def load_retail():
    spec=spec_from_file_location("retail",Path(__file__).with_name("smoke-maker-retail-cover-kvm.py"))
    module=module_from_spec(spec);spec.loader.exec_module(module);return module

base=load_retail()
COMMONS_NAME="QA Cover Lab front cover.png"
COMMONS_URL="https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/lab-card.png/384px-lab-card.png"
MARKER="MakerCoverSourceFixture"
COMMONS_RGB=(173,25,48)
PATH=Path("maker-emulator/maker/src/main/java/app/gbamaker/maker/CoverCatalog.java")

def stage(source,dest):
    # Exercise Kotlin-free production Java, UI, callbacks, and packager;
    # replace only transport in the disposable authored cover archive.
    base.stage(source,dest)
    path=dest/PATH
    text=path.read_text()
    marker='        if(json||!RetailCoverCatalog.allowed(address))throw new IOException("Fixture-only artwork transport");'
    fault='''        if(json&&address.startsWith(API+"?")){
            android.util.Log.i("MakerCoverSourceFixture","synthetic cover provider unavailable");
            throw new IOException("Synthetic provider offline");
        }
'''
    assert text.count(marker)==1
    path.write_text(text.replace(marker,fault+marker,1))
    assert path.read_text().replace(fault,"",1)==text

def fixtures(work):
    rom,cache=base.fixtures(work)
    folder=cache/"lab-cover-fixtures"
    metadata={k:{"value":v} for k,v in {
        "LicenseShortName":"CC0","LicenseUrl":"https://creativecommons.org/publicdomain/zero/1.0/",
        "Artist":"Fixture only","ImageDescription":"QA Cover Lab authored front cover"}.items()}
    payload={"query":{"pages":[{"ns":6,"title":"File:"+COMMONS_NAME,"imageinfo":[{
        "mime":"image/png","thumburl":COMMONS_URL,
        "descriptionurl":"https://commons.wikimedia.org/wiki/File:QA-Cover-Lab-Fixture.png",
        "extmetadata":metadata}]}]}}
    (folder/"commons.json").write_text(json.dumps(payload))
    (folder/"commons.png").write_bytes(base.flat_png(COMMONS_RGB))
    return rom,cache

def native_hashes(apk):
    values={}
    for arch,machine in (("arm64-v8a",183),("x86_64",62)):
        name=f"lib/{arch}/libmain.so"
        assert apk.namelist().count(name)==1
        data=apk.read(name)
        assert data[:7]==b"\x7fELF\x02\x01\x01" and struct.unpack_from("<HH",data,16)==(3,machine)
        values[name]=hashlib.sha256(data).hexdigest()
    assert len(set(values.values()))==2
    return values

def foreign_preview_title():
    # This exact fixture has no revision suffix, so RetailCoverCatalog
    # labels the edition "Base". Maker prepends it before truncating
    # the full visible dialog title; the legacy helper predates labels.
    return ("Base · Carátula · "+base.FOREIGN)[:48]

def verify_export(path,rom,expected):
    with zipfile.ZipFile(path) as apk:
        assert apk.testzip() is None and apk.read("assets/game.gba")==rom
        assert native_hashes(apk)==expected
        image=base.png.decode(apk.read(base.cover.ICON))
        assert base.png.points(image,[(94,93)])[(94,93)]==base.ART[base.FOREIGN]
        credits=apk.read(base.cover.CREDITS).decode()
        assert base.FOREIGN in credits and "Libretro" in credits
        assert all(name not in credits for name in (base.MAIN,COMMONS_NAME,"Wikimedia"))

def assert_choice(dev,name,checked,*,click=False):
    node=dev.finds(lambda n:dev.exact(name)(n) and n.get("checkable")=="true",scroll=True,label=name)
    assert node.get("checked")==("true" if checked else "false"),"unexpected choice for "+name
    if click:dev.click(node)

def wait_log(dev,needle,limit=45):
    until=time.monotonic()+limit
    while time.monotonic()<until:
        output=dev.run("logcat","-d","-s",MARKER+":I","*:S",timeout=12)
        if needle in output:return
        time.sleep(.5)
    raise AssertionError("missing synthetic barrier marker: "+needle)

def run(args,work,rom,cache):
    assert os.access("/dev/kvm",os.R_OK|os.W_OK) and re.fullmatch(r"emulator-\d+",args.serial or "")
    bt=args.sdk/"build-tools/35.0.0"
    assert hashlib.sha256(args.apk.read_bytes()).hexdigest()==args.sha256
    subprocess.run([str(bt/"apksigner"),"verify",str(args.apk)],check=True,timeout=30)
    assert f"package: name='{base.MAKER}'" in subprocess.check_output(
        [str(bt/"aapt2"),"dump","badging",str(args.apk)],text=True)
    with zipfile.ZipFile(args.apk) as maker, zipfile.ZipFile(io.BytesIO(maker.read("assets/player.apk"))) as player:
        expected=native_hashes(player)
    dev=base.Device(args.adb,args.serial)
    for key,value in (("ro.kernel.qemu","1"),("sys.boot_completed","1"),("ro.build.version.sdk","35"),("ro.debuggable","1")):
        assert dev.run("shell","getprop",key)==value
    assert f"package:{base.MAKER}" not in dev.run("shell","pm","list","packages",base.MAKER).splitlines()
    dev.run("shell","svc","wifi","disable");dev.run("shell","svc","data","disable")
    dev.run("shell","wm","size","400x820");dev.run("shell","wm","density","160");dev.screen=(400,820)
    dev.run("shell","input","keyevent","224");dev.run("shell","wm","dismiss-keyguard")
    base.deliver_rom(dev,rom)
    dev.run("install","--no-streaming",str(args.apk),timeout=120)
    base.seed(dev,cache);dev.open_maker();base.cover.import_fixture(dev,rom.name)

    def filters():dev.tap("Filtros");dev.see("Filtros y fuentes")
    def search():
        dev.click(dev.finds(base.cover.consent_button("positive"),label="apply source filters"))

    dev.tap("Buscar portada",scroll=True);dev.see("Portadas: 3")
    filters()
    dev.tap("Cualquier región",scroll=True);dev.tap("Europa",scroll=True)
    assert_choice(dev,"Wikimedia Commons",False,click=True)
    search()
    wait_log(dev,"synthetic cover provider unavailable")
    dev.see("Portadas: 2 · 1 fuente no disponible")
    dev.finds(base.tile(base.ALT),scroll=True,label="healthy retail tile survives failed source")
    print("PASS partial provider failure retains and labels other-source artwork",flush=True)

    filters()
    assert_choice(dev,"Libretro",True,click=True)
    search()
    dev.see("No se pudo consultar ninguna fuente")
    assert not any(base.tile(base.ALT)(n) for n in dev.dump())
    print("PASS sole failing provider is not labeled as having no matches",flush=True)

    filters()
    dev.tap("Europa",scroll=True);dev.tap("EE. UU. / Norteamérica",scroll=True)
    assert_choice(dev,"Wikimedia Commons",True,click=True)
    assert_choice(dev,"Libretro",False,click=True)
    search()
    dev.see("1 portada")

    dev.click(dev.finds(base.tile(base.FOREIGN),scroll=True,label="pick exact regional art"))
    # The provider query and UI redraw are asynchronous. A capture of the
    # gallery immediately after tapping a tile cannot certify its dialog.
    dev.see(foreign_preview_title(),label="exact regional preview dialog with edition label")
    dev.see("Al usarla confirmas que tienes permiso.",label="artwork preview permission notice")
    def ready(n):
        return (base.cover.consent_button("positive")(n) and dev.exact("Usar portada")(n)
                and n.get("enabled")=="true")
    dev.finds(ready,label="enabled selection button in regional preview")
    until=time.monotonic()+15
    while True:
        try:
            base.preview_pixels(dev,base.ART[base.FOREIGN])
            break
        except AssertionError as ex:
            if str(ex)!="selected preview colour not rendered" or time.monotonic()>=until:
                raise
            time.sleep(.4)
    dev.click(dev.finds(ready,label="select the rendered regional preview"))
    dev.tap("Crear APK",scroll=True)
    exported=work/"synthetic-multisource.apk"
    dev.exported(exported)
    subprocess.run([str(bt/"apksigner"),"verify",str(exported)],check=True,timeout=30)
    verify_export(exported,rom.read_bytes(),expected)
    print("MAKER_COVER_SOURCE_FEEDBACK_OK",flush=True)

def self_test(work,rom,cache):
    base.self_test(work,rom,cache)
    # This branch uses the original authored retail fixture, not the separate
    # revision-label branch. Catch an inventory mismatch before AVD boot.
    assert foreign_preview_title().startswith("Base · Carátula · QA Cover Lab")
    assert foreign_preview_title()!=base.preview_title(base.FOREIGN)
    assert set(base.ART)=={base.MAIN,base.ALT,base.FOREIGN,base.DEMO}
    folder=cache/"lab-cover-fixtures"
    doc=json.loads((folder/"commons.json").read_text())
    info=doc["query"]["pages"][0]["imageinfo"][0]
    assert info["thumburl"]==COMMONS_URL and info["mime"]=="image/png"
    px=base.png.decode((folder/"commons.png").read_bytes())
    assert base.png.points(px,[(94,93)])[(94,93)]==COMMONS_RGB and COMMONS_RGB not in base.ART.values()
    print("PASS separate deterministic authored imagery and Commons JSON; Android not run",flush=True)

def main():
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument("--self-test",action="store_true");arg.add_argument("--stage-source",nargs=2,type=Path)
    arg.add_argument("--disposable-avd",action="store_true");arg.add_argument("--serial");arg.add_argument("--apk",type=Path)
    arg.add_argument("--sha256");arg.add_argument("--sdk",type=Path,default=os.environ.get("ANDROID_SDK_ROOT"))
    arg.add_argument("--adb",default="adb");args=arg.parse_args()
    if args.stage_source:stage(*args.stage_source);return
    if not args.self_test and not(args.disposable_avd and args.apk and re.fullmatch(r"[a-f0-9]{64}",args.sha256 or "") and args.sdk):
        arg.error("Use a fresh AOSP guest and the exact synthetic candidate")
    with tempfile.TemporaryDirectory(prefix="maker-authored-multisource-") as tmp:
        work=Path(tmp);rom,cache=fixtures(work)
        if args.self_test:self_test(work,rom,cache)
        else:run(args,work,rom,cache)
if __name__=="__main__":main()
