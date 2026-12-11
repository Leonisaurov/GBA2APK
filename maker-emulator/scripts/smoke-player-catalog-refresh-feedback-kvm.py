#!/usr/bin/env python3
"""Exercise actual Maker export and the generated Player's opt-in offline catalog."""
import argparse
import hashlib
import importlib.util
import io
import os
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

HERE=Path(__file__).resolve().parent

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,HERE/path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

catalog=load("cache_lab","smoke-player-cheat-catalog-kvm.py")
retail=load("retail_lab","smoke-maker-retail-cover-kvm.py")
PRODUCTION="001af7901ae175352ee125888c7d1d2019d3940ef8dc1aa30d89b35d8d209287"
TAG="MakerOfflineCatalogFixture"
TARGET=Path("maker-emulator/player/src/main/java/com/gitsnup/mgbaandroid/LibretroCheatCatalog.java")
ENTRY="    static HttpResult getConditional(String address,int bound,String etag)throws IOException{"
BLOCKED='''    static HttpResult getConditional(String address,int bound,String etag)throws IOException{
        System.err.println("MakerOfflineCatalogFixture transport entered");
        throw new IOException("Synthetic transport is offline");
    }
    @SuppressWarnings("unused")
    private static HttpResult disabledRealTransport(String address,int bound,String etag)throws IOException{'''

def stage(src,dst):
    assert (src/".git").exists() and not dst.exists() and src.resolve()!=dst.resolve()
    dst.mkdir(mode=0o700)
    with subprocess.Popen(["git","-C",str(src),"archive","HEAD","maker-emulator"],stdout=subprocess.PIPE) as archive:
        subprocess.run(["tar","-x","-C",str(dst)],stdin=archive.stdout,check=True,timeout=40)
        archive.stdout.close()
        assert archive.wait()==0
    source=dst/TARGET
    old=source.read_text()
    assert old.count(ENTRY)==1 and TAG not in old
    source.write_text(old.replace(ENTRY,BLOCKED,1))
    assert source.read_text().replace(BLOCKED,ENTRY,1)==old
    print("PASS isolated archive; witness at Libretro transport entry; fixture cannot use actual network",flush=True)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def certify(bt,apk,want_package):
    actual=subprocess.check_output([str(bt/"apksigner"),"verify","--verbose","--print-certs",str(apk)],text=True,timeout=30)
    lines=re.findall(r"(?im)^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$",actual)
    assert len(lines)==1 and lines[0].lower()!=PRODUCTION and "Verified using v2 scheme (APK Signature Scheme v2): true" in actual
    badging=subprocess.check_output([str(bt/"aapt2"),"dump","badging",str(apk)],text=True,timeout=30)
    assert f"package: name='{want_package}'" in badging
    return lines[0].lower()

def native_hashes(z):
    expected={"arm64-v8a":183,"x86_64":62}; result={}
    for abi,machine in expected.items():
        key="lib/"+abi+"/libmain.so"
        assert z.namelist().count(key)==1
        data=z.read(key)
        assert data[:7]==b"\x7fELF\x02\x01\x01" and int.from_bytes(data[18:20],"little")==machine
        result[abi]=sha(data)
    assert len(set(result.values()))==2
    return result

def catalog_click(dev):
    dev.cheat_hub(shortcut=True)
    dev.tap_player("Buscar")
    dev.finds(dev.word("Buscar trucos"),label="provider picker")
    dev.tap_player("Libretro")

def transport_count(dev):
    out=dev.run("logcat","-d","-s","System.err:W","*:S",timeout=15)
    return sum(TAG+" transport entered" in line for line in out.splitlines())

def cached(dev):
    row=dev.finds(lambda n:dev.word("QA allowed row")(n) and catalog.lab.fully_visible(n),label="offline allowed row")
    assert catalog.lab.rect(row)[3]-catalog.lab.rect(row)[1]>=16
    dev.finds(lambda n:n.get("package")==dev.player and
              all(s in n.get("text","") for s in ("Caché:", "Formato no admitido: 1")),
              label="cache provenance and unsupported control row")
    assert not any(dev.word("¿Buscar trucos en Libretro?")(n) or
                   dev.word("¿Actualizar desde Libretro?")(n) for n in dev.dump())

def run(args,work,rom,record):
    assert os.access("/dev/kvm",os.R_OK|os.W_OK) and re.fullmatch(r"emulator-\d+",args.serial or "")
    bt=args.sdk/"build-tools/35.0.0"; maker=args.maker
    assert sha(maker.read_bytes())==args.sha256
    maker_cert=certify(bt,maker,retail.MAKER)
    with zipfile.ZipFile(maker) as outer, zipfile.ZipFile(io.BytesIO(outer.read("assets/player.apk"))) as inner:
        expected_native=native_hashes(inner)
    dev=retail.Device(args.adb,args.serial)
    for prop,want in (("ro.kernel.qemu","1"),("ro.build.version.sdk","35"),
                      ("sys.boot_completed","1"),("ro.debuggable","1")):
        assert dev.run("shell","getprop",prop)==want
    dev.run("shell","svc","wifi","disable");dev.run("shell","svc","data","disable")
    dev.run("shell","wm","size","400x820");dev.run("shell","wm","density","160");dev.screen=(400,820)
    dev.run("shell","input","keyevent","224");dev.run("shell","wm","dismiss-keyguard")
    retail.deliver_rom(dev,rom)
    assert f"package:{retail.MAKER}" not in dev.run("shell","pm","list","packages",retail.MAKER).splitlines()
    dev.run("install","--no-streaming",str(maker),timeout=120)
    dev.open_maker();retail.cover.import_fixture(dev,rom.name)
    dev.tap("Crear APK",scroll=True)
    exported=work/"authored-offline-catalog-player.apk";dev.exported(exported)
    package="app.gbamaker.game.g"+sha(rom.read_bytes())[:16]
    assert certify(bt,exported,package)!=maker_cert, "Player must use the fresh guest AndroidKeyStore"
    with zipfile.ZipFile(exported) as archive:
        assert native_hashes(archive)==expected_native and archive.read("assets/game.gba")==rom.read_bytes()
    dev.run("install","--no-streaming",str(exported),timeout=120)
    print("PASS actual Maker and DocumentsUI export, both ABIs, unique guest Player signature",flush=True)

    player=catalog.CatalogDevice(args.adb,args.serial)
    player.run("shell","wm","size","400x720")
    catalog.shell_identity(player,True)
    try:catalog.seed_guest(player,package,record)
    finally:catalog.shell_identity(player,False)
    player.wake();player.open(package);player.screen=catalog.catalog_viewport(player)
    assert transport_count(player)==0
    catalog_click(player);cached(player)
    player.tap_player("Actualizar")
    player.finds(player.word("¿Actualizar desde Libretro?"),label="explicit consent before any refresh")
    player.tap_player("Cancelar");cached(player)
    assert transport_count(player)==0,"cache or cancelled dialog entered network transport"

    player.run("shell","am","force-stop",package);player.open(package);player.screen=catalog.catalog_viewport(player)
    catalog_click(player);cached(player)
    assert transport_count(player)==0,"cold reopen used the transport"
    print("PASS cache opens without consent prompt or transport, including force-stop/reopen",flush=True)

    player.tap_player("QA allowed row")
    selected=lambda node: node.get("package")==package and "1 elegidos" in node.get("text","")
    player.finds(selected,label="one result selected before refresh")
    player.finds(lambda node: player.word("Guardar apagados")(node) and node.get("enabled")=="true",
                 label="save enabled before refresh")
    player.tap_player("Actualizar")
    player.finds(player.word("¿Actualizar desde Libretro?"),label="confirm one blocked refresh")
    player.tap_player("Actualizar")
    player.finds(player.word("Reintentar"),label="blocked refresh retains previous cache")
    player.finds(lambda node: selected(node) and node.get("text","").startswith(
        "No se actualizó. Se conserva la copia.") and catalog.lab.fully_visible(node),
        label="visible notice, selected result and previous cache")
    player.finds(lambda node: player.word("Guardar apagados")(node) and node.get("enabled")=="true",
                 label="save stays enabled after failed refresh")
    cached(player)
    assert transport_count(player)==1,"positive control did not exercise exactly one guarded refresh"
    print("PASS transport can only be entered on explicit refresh, retains cache when refused",flush=True)

    player.run("shell","am","force-stop",package)
    catalog.shell_identity(player,True)
    try:player.run("shell","rm","-f",f"/data/user/0/{package}/files/libretro-catalog-v1/{record.name}")
    finally:catalog.shell_identity(player,False)
    player.wake();player.open(package);player.screen=catalog.catalog_viewport(player)
    catalog_click(player)
    player.finds(player.word("¿Buscar trucos en Libretro?"),label="absent cache asks before transport")
    player.tap_player("Cancelar")
    player.finds(player.word("Buscar trucos"),label="cancel on cache miss restores provider picker")
    assert transport_count(player)==1,"cancelling a cache miss entered transport"
    print("MAKER_CATALOG_REFRESH_FEEDBACK_OK",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--stage-source",nargs=2,type=Path)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--serial");p.add_argument("--maker",type=Path);p.add_argument("--sha256")
    p.add_argument("--sdk",type=Path);p.add_argument("--adb",default="adb");p.add_argument("--java",default="java")
    args=p.parse_args()
    if args.stage_source:stage(*args.stage_source);return
    if not args.self_test and not (args.maker and args.sdk and re.fullmatch(r"[a-f0-9]{64}",args.sha256 or "")):
        p.error("A fresh AOSP guest and exact synthetic APK are required")
    with tempfile.TemporaryDirectory(prefix="maker-catalog-guest-") as d:
        work=Path(d);classes=work/"classes";classes.mkdir()
        catalog.build_fixture_tool(args,classes)
        rom,record=catalog.make_case(args,classes,work,"correct",0)
        assert record.name=="catalog-"+sha(rom.read_bytes())
        if args.self_test:
            catalog.check_compact_capture()
            catalog.check_startup_guard()
            print("PASS authored cache replay and Android viewport/startup controls; Android not run")
        else:run(args,work,rom,record)
if __name__=="__main__":main()
