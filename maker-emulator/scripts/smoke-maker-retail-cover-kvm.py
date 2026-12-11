#!/usr/bin/env python3
"""Offline Android 35 test for regional Libretro gallery art (authored fixtures only)."""
import argparse
import hashlib
import importlib.util
import io
import json
import os
import re
import struct
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path
from shlex import quote

ROOT = Path(__file__).resolve().parents[1]
def module(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    loaded=importlib.util.module_from_spec(spec); spec.loader.exec_module(loaded); return loaded

cover=module("cover_lab",ROOT/"scripts/smoke-maker-cover-kvm.py")
png=module("cover_png",ROOT/"experiments/link-serial-only/sdk-link-png.py")
MAKER=cover.MAKER
TITLE="QA Cover Lab"
MAIN=TITLE+" (Europe) (En,Fr,De,Es,It,Nl)"
ALT=MAIN+" (Alternate)"
REV=MAIN+" (Rev 1)"
FOREIGN=TITLE+" (USA) (En,Es)"
DEMO=MAIN+" (Demo) (Alternate)"
ART={MAIN:(32,171,89),ALT:(216,41,171),REV:(156,70,219),FOREIGN:(29,97,231),DEMO:(237,121,34)}

# This code is only applied to a disposable source archive; no tracked production
# file is patched. Leave provider URL validation in place and replace only I/O.
METHOD='    private static byte[] request(String address,int cap,boolean json) throws IOException {'
HOOK='''    private static byte[] request(String address,int cap,boolean json) throws IOException {
        if(json||!RetailCoverCatalog.allowed(address))throw new IOException("Fixture-only artwork transport");
        if(!address.contains("/Named_Boxarts/"))throw new IOException("Fixture-only artwork directory");
        String name=URLDecoder.decode(address.substring(address.lastIndexOf('/')+1),"UTF-8");
        if(!java.util.Arrays.asList(__FIXTURE_NAMES__).contains(name))
            throw new IOException("Fixture-only artwork name");
        File f=new File("/data/user/0/app.gbamaker.maker/cache/lab-cover-fixtures",name);
        if(!f.isFile()||f.length()<32||f.length()>Math.min(cap,65536))
            throw new IOException("Fixture-only artwork size");
        return java.nio.file.Files.readAllBytes(f.toPath());
    }

    @SuppressWarnings("unused")
    private static byte[] realNetworkRequestDisabledInLab(String address,int cap,boolean json) throws IOException {'''.replace(
    "__FIXTURE_NAMES__",",".join(json.dumps(name+".png") for name in ART))


def stage(source, dest):
    path=Path("maker-emulator/maker/src/main/java/app/gbamaker/maker/CoverCatalog.java")
    assert source.resolve()!=dest.resolve() and not dest.exists()
    assert (source/".git").exists(), "tracked checkout required"
    assert (source/path).read_text().count(METHOD)==1
    dest.mkdir(mode=0o700)
    archive=subprocess.Popen(["git","-C",str(source),"archive","HEAD","maker-emulator"],stdout=subprocess.PIPE)
    try:
        subprocess.run(["tar","-x","-C",str(dest)],stdin=archive.stdout,check=True)
    finally:
        archive.stdout.close()
    assert archive.wait()==0
    p=dest/path; old=p.read_text()
    assert old.count(METHOD)==1 and HOOK not in old
    p.write_text(old.replace(METHOD,HOOK,1))
    assert p.read_text().replace(HOOK,METHOD,1)==old
    activity=p.with_name("MakerActivity.java")
    original=activity.read_text()
    entry="            RetailIndex.Snapshot index=RetailIndex.load(getCacheDir());"
    injected=('            if("Japón".equals(RetailCoverCatalog.REGIONS[region]))'
              'throw new IOException("Fixture-only catalog unavailable");\n')
    assert original.count(entry)==1 and injected not in original
    activity.write_text(original.replace(entry,injected+entry,1))
    assert activity.read_text().replace(injected,"",1)==original
    print("PASS isolated source archive: fixture transport and one offline region only",flush=True)


def flat_png(rgb):
    def chunk(kind, data):
        return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
    return png.PNG+chunk(b"IHDR",struct.pack(">IIBBBBB",192,192,8,2,0,0,0))+chunk(
        b"IDAT",zlib.compress((b"\0"+bytes(rgb)*192)*192))+chunk(b"IEND",b"")


def fixtures(work):
    root=work/"cache"; images=root/"lab-cover-fixtures"; images.mkdir(parents=True)
    data=bytearray(cover.fixture())
    data[0xa0:0xac]=TITLE.upper().encode()
    data[0xac:0xb0]=b"QACL"
    data[0xbd]=(-0x19-sum(data[0xa0:0xbd]))&255
    rom=work/(TITLE+".gba"); rom.write_bytes(data)
    for name,rgb in ART.items():(images/(name+".png")).write_bytes(flat_png(rgb))
    (root/"libretro-gba-index-v1").write_text("".join("Named_Boxarts/"+name+".png\n" for name in ART))
    (root/"no-intro-gba-editions-v1.dat").write_text(
        f'clrmamepro (\n)\ngame (\n name "{MAIN}"\n rom ( name "{MAIN}.gba" size 512 '
        f'crc {zlib.crc32(data):08X} md5 {hashlib.md5(data).hexdigest().upper()} '
        f'sha1 {hashlib.sha1(data).hexdigest().upper()} serial "QACL" )\n)\n')
    return rom,root


class Device(cover.Device):
    def submit_android28_save(self):
        # Current DocumentsUI exposes its own Save button. Use that owned
        # control rather than the API28 filename/IME key sequence.
        self.click(self.finds(self.is_save_button,label="Android 35 DocumentsUI Save"))
    def diagnostics_safe(self):
        return "offline authored fixture, no third-party media"


def deliver_rom(dev, rom, wait=45, pause=time.sleep):
    """Stage through adb, then cross the real shared-storage boundary as shell."""
    dest="/sdcard/Download/"+rom.name
    expected=hashlib.sha256(rom.read_bytes()).hexdigest()
    assert dev.run("shell","id","-u",timeout=5)=="2000", "expected ordinary adb shell"
    stage=dev.run("shell","mktemp","/data/local/tmp/maker-cover-rom.XXXXXXXX",timeout=5)
    assert re.fullmatch(r"/data/local/tmp/maker-cover-rom\.[A-Za-z0-9]+",stage), "unexpected staging path"
    try:
        # Never let an adb push progress message substitute for a successful
        # exit or for readback. Using shell redirection on the emulated
        # Downloads mount avoids adb-sync chmod/mtime at that boundary.
        dev.run("push",str(rom),stage,timeout=12)
        staged=dev.run("shell","sha256sum",stage,timeout=5)
        if staged.partition(" ")[0]!=expected:raise AssertionError("staged ROM hash mismatch")
        deadline=time.monotonic()+wait
        state="no ready user/storage evidence"
        while time.monotonic()<deadline:
            try:
                current=dev.run("shell","am","get-current-user",timeout=5)
                state="disposable user 0 not foreground"
                if current=="0":
                    state="user 0 locked"
                    unlocked=dev.run("shell","am","get-started-user-state","0",timeout=5)
                    if unlocked=="RUNNING_UNLOCKED":
                        state="Downloads write not ready"
                        dev.run("shell",f"mkdir -p /sdcard/Download && cat {quote(stage)} > {quote(dest)}",timeout=8)
                        state="Downloads readback not ready"
                        saved=dev.run("shell",f"sha256sum {quote(dest)}",timeout=5)
                        if saved.partition(" ")[0]!=expected:raise AssertionError("Downloads ROM hash mismatch")
                        print("PASS unlocked user 0: authored ROM written and hash-verified in Downloads",flush=True)
                        return
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
                # Boot completion does not guarantee the user's FUSE mount
                # is ready for a successful write/readback. Retry only bounded.
                pass
            pause(.5)
        raise AssertionError("Android Downloads did not become usable: "+state)
    finally:
        dev.run("shell","rm","-f",stage,timeout=5)


def seed(dev, cache):
    dev.run("root");dev.run("wait-for-device",timeout=40)
    assert dev.run("shell","id","-u")=="0"
    try:
        app="/data/user/0/"+MAKER; uid=dev.run("shell","stat","-c","%u",app)
        assert re.fullmatch(r"\d+",uid) and int(uid)>=10000
        for family in ("iptables","ip6tables"):
            rule=("OUTPUT","-m","owner","--uid-owner",uid,"-j","REJECT")
            dev.run("shell",family,"-I",*rule);dev.run("shell",family,"-C",*rule)
        tmp="/data/local/tmp/maker-lab-cover-seed"
        dev.run("shell","mkdir",tmp)
        dev.run("push",str(cache)+"/.",tmp)
        dev.run("shell",f"mkdir -p {app}/cache && cp -R {tmp}/. {app}/cache/ && "
                        f"chown -R {uid}:{uid} {app}/cache && restorecon -R {app}/cache && rm -rf {tmp}")
        assert dev.run("shell","stat","-c","%u",f"{app}/cache/libretro-gba-index-v1")==uid
    finally:
        dev.run("unroot");dev.run("wait-for-device",timeout=40)
        assert dev.run("shell","id","-u")=="2000"


def tile(name):
    return lambda n:(n.get("package")==MAKER and n.get("clickable")=="true" and n.get("enabled")=="true"
                     and n.get("content-desc","").startswith("Carátula · "+name+","))


def preview_title(name):
    # MakerActivity.showCoverPreview passes the cover title through labelText,
    # which uses at most 48 Unicode code points. These fixtures lack controls
    # or surrounding whitespace. A truncated title alone cannot prove variant.
    edition={MAIN:"Base",ALT:"Base · Alternativa",REV:"Rev. 1"}[name]
    return (edition+" · Carátula · "+name)[:48]


def preview_pixels(dev, target):
    capture=subprocess.check_output(dev.cmd+["exec-out","screencap","-p"],timeout=10)
    frame=png.decode(capture); w,h=frame[:2]
    grid=[(x,y) for x in range(w//6,w*5//6,8) for y in range(h//8,h*7//8,8)]
    samples=png.points(frame,grid)
    assert sum(rgb==target for rgb in samples.values())>=36,"selected preview colour not rendered"


PLAYER_LIBS={"lib/arm64-v8a/libmain.so":183,"lib/x86_64/libmain.so":62}


def player_native_hashes(apk):
    """Require one distinct, correctly typed ELF for each actual Player ABI."""
    digests={}
    for name,machine in PLAYER_LIBS.items():
        matches=[entry for entry in apk.infolist() if entry.filename==name]
        assert len(matches)==1,"missing or duplicate Player ABI library: "+name
        with apk.open(matches[0]) as content:
            header=content.read(64)
            assert (len(header)==64 and header[:7]==b"\x7fELF\x02\x01\x01" and
                    struct.unpack_from("<HH",header,16)==(3,machine)), "wrong native Player ELF type: "+name
            digest=hashlib.sha256(header)
            for data in iter(lambda:content.read(65536),b""):digest.update(data)
            digests[name]=digest.hexdigest()
    assert len(set(digests.values()))==len(PLAYER_LIBS), "Player ABIs did not carry distinct binary data"
    return digests


def embedded_player_hashes(maker):
    with zipfile.ZipFile(maker) as apk:
        matches=[entry for entry in apk.infolist() if entry.filename=="assets/player.apk"]
        assert len(matches)==1,"expected exactly one embedded Player APK"
        with zipfile.ZipFile(io.BytesIO(apk.read(matches[0]))) as player:
            return player_native_hashes(player)


def verify_export(archive,rom,native):
    with zipfile.ZipFile(archive) as apk:
        assert apk.testzip() is None
        assert apk.read("assets/game.gba")==rom
        assert player_native_hashes(apk)==native, "generated APK did not preserve the original dual-ABI Player"
        raster=png.decode(apk.read(cover.ICON))
        assert raster[:2]==(192,192)
        assert png.points(raster,[(94,93)])[(94,93)]==ART[REV]
        credits=apk.read(cover.CREDITS).decode()
        assert REV in credits and ALT not in credits and FOREIGN not in credits and DEMO not in credits


def run(args,work,rom,cache):
    assert os.access("/dev/kvm",os.R_OK|os.W_OK),"No KVM; Android not run"
    assert re.fullmatch(r"emulator-\d+",args.serial or "")
    apk=args.apk
    assert hashlib.sha256(apk.read_bytes()).hexdigest()==args.sha256
    bt=args.sdk/"build-tools/35.0.0"
    subprocess.run([str(bt/"apksigner"),"verify",str(apk)],check=True,timeout=30)
    assert f"package: name='{MAKER}'" in subprocess.check_output([str(bt/"aapt2"),"dump","badging",str(apk)],text=True)
    native=embedded_player_hashes(apk)
    print("PASS signed lab Maker embeds distinct arm64-v8a and x86_64 native Players",flush=True)
    dev=Device(args.adb,args.serial)
    for key,value in (("ro.kernel.qemu","1"),("sys.boot_completed","1"),("ro.build.version.sdk","35"),("ro.debuggable","1")):
        assert dev.run("shell","getprop",key)==value
    assert f"package:{MAKER}" not in dev.run("shell","pm","list","packages",MAKER).splitlines()
    dev.run("shell","svc","wifi","disable");dev.run("shell","svc","data","disable")
    dev.run("shell","wm","size","400x820");dev.run("shell","wm","density","160");dev.screen=(400,820)
    dev.run("shell","input","keyevent","224");dev.run("shell","wm","dismiss-keyguard")
    deliver_rom(dev,rom)
    dev.run("install","--no-streaming",str(apk),timeout=120)
    seed(dev,cache);dev.open_maker();cover.import_fixture(dev,rom.name)
    print("PASS DocumentsUI exposed the authored ROM and Maker opened its customization dialog",flush=True)
    dev.tap("Buscar portada",scroll=True);dev.see("Portadas")
    # First load must contain the foreign tile (negative control of filter oracle).
    dev.see("Portadas: 4");dev.finds(tile(FOREIGN),scroll=True,label="foreign control before region filter")
    dev.tap("Filtros");dev.see("Filtros y fuentes")
    dev.tap("Cualquier región",scroll=True);dev.tap("Japón",scroll=True)
    dev.click(dev.finds(cover.consent_button("positive"),label="apply failing Japan filter"))
    dev.see("Libretro · Sin conexión")
    assert not any(any(tile(name)(node) for name in ART) for node in dev.dump()),"old-region art still selectable"
    print("PASS failed different-region query leaves no old-region tiles selectable",flush=True)
    dev.tap("Filtros");dev.see("Filtros y fuentes")
    dev.tap("Japón",scroll=True);dev.tap("Europa",scroll=True)
    dev.click(dev.finds(cover.consent_button("positive"),label="apply Europe filter"))
    dev.see("Portadas: 3")
    for name in (MAIN,ALT,REV):dev.finds(tile(name),scroll=True,label=name)
    assert not any(tile(FOREIGN)(node) or tile(DEMO)(node) for node in dev.dump())
    dev.finds(lambda n: n.get("text")=="Rev. 1 · Libretro",scroll=True,label="readable revision badge")
    dev.click(dev.finds(tile(REV),scroll=True,label="select revision"))
    dev.see(preview_title(REV),label="preview begins with revision label")
    dev.see("Al usarla confirmas que tienes permiso.",label="artwork preview permission notice")
    use=dev.finds(lambda n:cover.consent_button("positive")(n) and
                  dev.exact("Usar portada")(n) and n.get("enabled")=="true",
                  label="enabled Use Cover button in artwork preview")
    preview_pixels(dev,ART[REV])
    print("PASS revision preview shows exact fixture pixels and an enabled selection button",flush=True)
    dev.click(use)
    dev.tap("Crear APK",scroll=True)
    exported=work/"synthetic-export.apk"
    dev.exported(exported)
    subprocess.run([str(bt/"apksigner"),"verify",str(exported)],check=True,timeout=30)
    verify_export(exported,rom.read_bytes(),native)
    print("PASS regional tiles, revision visible and selected, preview pixels and exported icon/credits",flush=True)


def check_download_boundary(rom):
    expected=hashlib.sha256(rom.read_bytes()).hexdigest()
    temp="/data/local/tmp/maker-cover-rom.FixtureProbe"
    attempts=[("shell","id","-u"),("shell","mktemp","/data/local/tmp/maker-cover-rom.XXXXXXXX"),
              ("push",str(rom),temp),("shell","sha256sum",temp)]
    copy=("shell",f"mkdir -p /sdcard/Download && cat {temp} > {quote('/sdcard/Download/'+rom.name)}")
    checksum=("shell",f"sha256sum {quote('/sdcard/Download/'+rom.name)}")
    foreground=("shell","am","get-current-user")
    unlocked=("shell","am","get-started-user-state","0")
    cleanup=("shell","rm","-f",temp)

    class Fake:
        def __init__(self,calls):self.calls=list(calls)
        def run(self,*args,timeout):
            route,result=self.calls.pop(0)
            assert args==route and timeout>0,(args,route)
            if isinstance(result,Exception):raise result
            return result

    denied=subprocess.CalledProcessError(1,copy)
    prefix=list(zip(attempts,["2000",temp,"push complete",expected+"  fixture"]))
    good=Fake(prefix+[(foreground,"10"),(foreground,"0"),(unlocked,"RUNNING_LOCKED"),
                      (foreground,"0"),(unlocked,"RUNNING_UNLOCKED"),(copy,denied),
                      (foreground,"0"),(unlocked,"RUNNING_UNLOCKED"),(copy,""),
                      (checksum,expected+"  fixture"),(cleanup,"")])
    deliver_rom(good,rom,pause=lambda _:None)
    assert not good.calls
    failed=Fake(prefix[:2]+[(attempts[2],subprocess.CalledProcessError(1,attempts[2],
                 output="1 file pushed")),(cleanup,"")])
    try:deliver_rom(failed,rom,pause=lambda _:None)
    except subprocess.CalledProcessError:pass
    else:raise AssertionError("adb push progress must not override its failure")
    assert not failed.calls
    wrong=Fake(prefix+[(foreground,"0"),(unlocked,"RUNNING_UNLOCKED"),(copy,""),
                       (checksum,"0"*64+"  fixture"),(cleanup,"")])
    try:deliver_rom(wrong,rom,pause=lambda _:None)
    except AssertionError as failure:assert str(failure)=="Downloads ROM hash mismatch"
    else:raise AssertionError("wrong Downloads bytes were accepted")
    assert not wrong.calls

def self_test(work,rom,cache):
    assert sum(rom.read_bytes()[0xa0:0xbe])+0x19 & 255 == 0
    assert (cache/"libretro-gba-index-v1").read_text().splitlines()==["Named_Boxarts/"+n+".png" for n in ART]
    for name,rgb in ART.items():
        px=png.decode((cache/"lab-cover-fixtures"/(name+".png")).read_bytes())
        assert png.points(px,[(94,93)])[(94,93)]==rgb
    def fixture_elf(machine):
        header=bytearray(64)
        header[:7]=b"\x7fELF\x02\x01\x01"
        struct.pack_into("<HH",header,16,3,machine)
        return bytes(header)
    libs={name:fixture_elf(machine) for name,machine in PLAYER_LIBS.items()}
    def pack_bytes(entries):
        result=io.BytesIO()
        with zipfile.ZipFile(result,"w") as bundle:
            for name,content in entries.items():bundle.writestr(name,content)
        return result.getvalue()
    maker=work/"template-owner.apk"
    maker.write_bytes(pack_bytes({"assets/player.apk":pack_bytes(libs)}))
    native=embedded_player_hashes(maker)
    for wrong in ({name:libs[name] for name in list(libs)[:1]},
                   {name:fixture_elf(62) for name in libs}):
        maker.write_bytes(pack_bytes({"assets/player.apk":pack_bytes(wrong)}))
        try:embedded_player_hashes(maker)
        except AssertionError:pass
        else:raise AssertionError("incomplete or mislabeled Player template passed the ABI gate")
    probe=work/"oracle.apk"
    for name in (REV,ALT,MAIN):
        with zipfile.ZipFile(probe,"w") as z:
            z.writestr("assets/game.gba",rom.read_bytes()); z.writestr(cover.ICON,flat_png(ART[name]))
            z.writestr(cover.CREDITS,name)
            for path,data in libs.items():z.writestr(path,data)
        if name==REV:verify_export(probe,rom.read_bytes(),native)
        else:
            try:verify_export(probe,rom.read_bytes(),native)
            except AssertionError:pass
            else:raise AssertionError("wrong edition icon accepted as revision")
    with zipfile.ZipFile(probe,"w") as z:
        z.writestr("assets/game.gba",rom.read_bytes());z.writestr(cover.ICON,flat_png(ART[REV]))
        z.writestr(cover.CREDITS,REV)
        for path,data in libs.items():z.writestr(path,data+b"rewritten")
    try:verify_export(probe,rom.read_bytes(),native)
    except AssertionError:pass
    else:raise AssertionError("rewritten native libraries passed as original")
    assert preview_title(REV).startswith("Rev. 1 · Carátula · QA Cover Lab")
    assert len(set(map(preview_title,(MAIN,ALT,REV))))==3
    assert tile(ALT)(ET.Element("node",{"package":MAKER,"clickable":"true","enabled":"true",
        "content-desc":"Carátula · "+ALT+", Libretro"}))
    check_download_boundary(rom)
    print("PASS authored media, APK colour/credit, dual ELF ABIs, owned tile, and Downloads readiness controls; Android not run")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true");p.add_argument("--stage-source",nargs=2,type=Path)
    p.add_argument("--disposable-avd",action="store_true");p.add_argument("--serial");p.add_argument("--apk",type=Path)
    p.add_argument("--sha256");p.add_argument("--sdk",type=Path,default=os.environ.get("ANDROID_SDK_ROOT"))
    p.add_argument("--adb",default="adb");a=p.parse_args()
    if a.stage_source:stage(*a.stage_source);return
    if not a.self_test and not(a.disposable_avd and a.apk and re.fullmatch(r"[a-f0-9]{64}",a.sha256 or "") and a.sdk):
        p.error("Use only a fresh AOSP guest and the exact lab candidate APK")
    with tempfile.TemporaryDirectory(prefix="maker-authored-cover-") as temp:
        work=Path(temp);rom,cache=fixtures(work)
        if a.self_test:self_test(work,rom,cache)
        else:run(a,work,rom,cache)


if __name__=="__main__":
    main()
