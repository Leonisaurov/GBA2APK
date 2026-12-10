#!/usr/bin/env python3
"""Smoke exact Maker 0.1.12 or 0.1.14 on a fresh disposable Android API 28 AVD."""
import argparse
import hashlib
import io
import os
import re
import struct
import subprocess
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

MAKER = "app.gbamaker.maker"
ICON = "res/drawable-nodpi-v4/maker_game_icon.png"
CREDITS = "assets/COVER-CREDITS.txt"
ORIGINAL = "Diseño original generado en tu dispositivo por GBA2APK Maker. No es una portada oficial."
ID = "BPES"


def fixture():
    """Authored reset loop + 0xc0 header, no Nintendo logo or commercial bytes."""
    rom = bytearray(512)
    struct.pack_into("<I", rom, 0, 0xea00002e)       # ARM B from reset to 0xc0
    struct.pack_into("<I", rom, 0xc0, 0xeafffffe)    # ARM self-loop
    rom[0xa0:0xac] = b"POKEMON EMER"                 # header metadata only
    rom[0xac:0xb0] = ID.encode("ascii")
    rom[0xb0:0xb2] = b"00"
    rom[0xb2] = 0x96
    rom[0xbd] = (-0x19 - sum(rom[0xa0:0xbd])) & 255
    assert len(rom) == 512 and (sum(rom[0xa0:0xbe]) + 0x19) % 256 == 0
    return bytes(rom)


def verify_generated(archive, rom, original):
    with zipfile.ZipFile(archive) as apk:
        assert apk.read("assets/game.gba") == rom, "unexpected payload"
        png = apk.read(ICON)
        assert png.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
        assert struct.unpack(">II", png[16:24]) == (192, 192), "unexpected icon size"
        if original:
            assert apk.read(CREDITS).decode("utf-8").strip() == ORIGINAL
        else:
            assert CREDITS not in apk.namelist(), "reset/default retained original-art attribution"
        return hashlib.sha256(png).hexdigest()


def fold(text):
    return (text or "").strip().casefold()


def ime_state(dump):
    # AOSP API 28 field line. Never log the raw dump with editor/composition state.
    matches=re.findall(r"(?m)^[ \t]*mShowRequested=(?:true|false) "
                       r"mShowExplicitlyRequested=(?:true|false) "
                       r"mShowForced=(?:true|false) mInputShown=(true|false)[ \t]*\r?$",dump or "")
    return None if len(matches)!=1 else matches[0]=="true"


class Device:
    def __init__(self, adb, serial):
        self.cmd = [adb, "-s", serial]
        self.screen = (400, 720)

    def run(self, *args, timeout=40):
        return subprocess.check_output(self.cmd + list(args), text=True, timeout=timeout).strip()

    def fresh_ui_tree(self, path="/data/local/tmp/maker-cover-kvm.xml"):
        # API28 uiautomator can return zero on a null root without writing.
        # Remove the previous snapshot or subsequent reads can false-pass
        # against a previous dialog/window.
        self.run("shell", "rm", "-f", path, timeout=8)
        self.run("shell", "uiautomator", "dump", path, timeout=12)
        doc=ET.fromstring(self.run("shell", "cat", path, timeout=8))
        if doc.tag!="hierarchy" or doc.find(".//node") is None:
            raise ET.ParseError("empty automation hierarchy")
        return doc

    def dump(self):
        return self.fresh_ui_tree().findall(".//node")

    def click(self, node):
        xy = list(map(int, re.findall(r"\d+", node.get("bounds", ""))))
        assert len(xy) == 4 and xy[2] > xy[0] and xy[3] > xy[1], node.attrib
        self.run("shell", "input", "tap", str((xy[0]+xy[2])//2), str((xy[1]+xy[3])//2))

    def finds(self, predicate, *, seconds=26, scroll=False, label=None):
        stop = time.monotonic() + seconds
        w,h = self.screen
        loops = 0
        while time.monotonic() < stop:
            try:
                for node in self.dump():
                    if predicate(node) and node.get("bounds", "[0,0][0,0]") != "[0,0][0,0]":
                        return node
                loops += 1
                if scroll:
                    low,high=str(h*3//4),str(h//3)
                    # Look down first, then return upward if an action was already above us.
                    begin,end=(low,high) if loops%8<5 else (high,low)
                    self.run("shell","input","swipe",str(w//2),begin,str(w//2),end,"250")
                time.sleep(.2)
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                time.sleep(.5)
        raise AssertionError(f"Android UI element missing ({loops} scans): {label or 'expected control'}; {self.diagnostic()}")

    @staticmethod
    def exact(text, package=MAKER):
        return lambda n:(package is None or n.get("package","")==package) and fold(n.get("text"))==fold(text)

    def see(self,text,**kwargs):
        return self.finds(self.exact(text),**kwargs)

    def tap(self,text,package=MAKER,**kwargs):
        self.click(self.finds(self.exact(text,package),**kwargs))

    def back(self):
        self.run("shell","input","keyevent","4")

    def open_maker(self):
        self.run("shell","am","start","-W","-n",f"{MAKER}/{MAKER}.MakerActivity")

    @staticmethod
    def is_documents(node):
        return "documentsui" in node.get("package","").lower()

    def current_focus(self):
        state=self.run("shell","dumpsys","window","windows",timeout=8)
        line=next((line for line in state.splitlines() if "mCurrentFocus=" in line),"").lower()
        if "documentsui" in line:return "documentsui"
        if MAKER in line:return "maker"
        return "other-window" if line else "unknown"

    def input_method_visible(self):
        try:
            return ime_state(self.run("shell","dumpsys","input_method",timeout=8))
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
            return None

    @staticmethod
    def is_title_editor(node):
        return Device.is_documents(node) and node.get("class")=="android.widget.EditText" and (
            node.get("resource-id")=="android:id/title"
            or node.get("resource-id","").endswith(":id/display_name"))

    @staticmethod
    def is_save_button(node):
        return Device.is_documents(node) and node.get("enabled")=="true" and node.get("clickable")=="true" and (
            node.get("resource-id")=="android:id/button1"
            or node.get("resource-id","").endswith(":id/button_save")
            or fold(node.get("text")) in ("save","guardar"))

    def submit_android28_save(self):
        # Android 9's SaveFragment handles KEYCODE_ENTER from the focused
        # filename editor with the same performSave() used by the Save button.
        # Never dispatch Back merely because a coordinate appears obstructed.
        editor=self.finds(self.is_title_editor,label="DocumentsUI create-document filename editor")
        assert editor.get("text","").strip(),"DocumentsUI filename editor was empty"
        if editor.get("focused")!="true":self.click(editor)
        self.finds(lambda n:self.is_title_editor(n) and n.get("focused")=="true",
                   label="focused DocumentsUI filename editor")
        hidden=self.input_method_visible()
        if hidden is True:
            if self.current_focus()!="documentsui":
                raise AssertionError("IME shown but DocumentsUI is not focused")
            self.back()
            deadline=time.monotonic()+10
            while time.monotonic()<deadline:
                hidden=self.input_method_visible()
                if hidden is False:break
                time.sleep(.25)
        if hidden is not False or self.current_focus()!="documentsui":
            raise AssertionError(f"Could not verify DocumentsUI with hidden IME; {self.diagnostic()}")
        # Re-read after keyboard dismissal/window relayout; old coordinates
        # and a stale focus assertion do not prove Enter targets the editor.
        self.finds(lambda n:self.is_title_editor(n) and n.get("focused")=="true",
                   label="filename editor retained focus after IME check")
        self.finds(self.is_save_button,label="enabled DocumentsUI Save in Downloads")
        self.run("shell","input","keyevent","66")
        print("PASS SAF lab: focused filename + hidden IME, sent Android 9 Save Enter",flush=True)

    def diagnostic(self):
        """Summarize only known states; never publish raw UI text, file names or dumps."""
        kind="unknown"
        try:
            kind=self.current_focus()
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
            pass
        try:
            known=set()
            for node in self.dump():
                package=node.get("package","")
                text=fold(node.get("text"))
                if package==MAKER:
                    for prefix,name in (("apk guardada.","saved"),("guardando la apk","writing"),
                                        ("no pude escribir la apk","write-error"),
                                        ("la apk temporal ya no","pending-missing")):
                        if text.startswith(prefix):known.add(name)
                elif self.is_documents(node):
                    if self.is_downloads_root(node):known.add("downloads-root")
                    if self.is_roots_button(node):known.add("roots-button")
                    if text in ("recent","recientes"):known.add("recents-label")
                    if text in ("downloads","descargas"):known.add("downloads-label")
                    if node.get("resource-id")=="android:id/button1" or node.get("resource-id","").endswith(":id/button_save"):
                        known.add("primary-enabled" if node.get("enabled")=="true" else "primary-disabled")
                    if self.is_title_editor(node):
                        known.add("filename-focused" if node.get("focused")=="true" else "filename-unfocused")
                    if text in ("replace","reemplazar","sobrescribir"):known.add("overwrite-prompt")
            flags=",".join(sorted(known)) or "none-visible"
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
            flags="unavailable"
        ime=self.input_method_visible()
        state="unknown" if ime is None else "shown" if ime else "hidden"
        return f"focused={kind}, ime={state}, known-visible-states={flags}"

    @staticmethod
    def is_roots_button(node):
        return (Device.is_documents(node) and node.get("enabled")=="true"
                and node.get("content-desc","") in ("Show roots","Mostrar raíces",
                    "Open navigation drawer","Abrir panel de navegación"))

    @staticmethod
    def is_downloads_root(node):
        # AOSP RootItem binds its title to android.R.id.title. A toolbar
        # header or file called Downloads is not a root-picker row.
        return (Device.is_documents(node) and node.get("enabled")=="true"
                and node.get("resource-id")=="android:id/title"
                and node.get("class")=="android.widget.TextView"
                and fold(node.get("text")) in ("downloads","descargas"))

    def downloads(self, fixture_name=None):
        def is_fixture(node):
            return (fixture_name is not None and self.is_documents(node)
                    and node.get("enabled")=="true"
                    and fold(node.get("text"))==fold(fixture_name))

        # Recents may already display the unique authored fixture. Likewise
        # the roots drawer may already be open on a fresh picker. Check both
        # before doing an unconditional toggle, using a single fresh tree.
        first_node=self.finds_ordered((is_fixture,self.is_downloads_root,self.is_roots_button),
                                      label="Downloads fixture, visible root or drawer button")
        if is_fixture(first_node):return first_node
        if self.is_roots_button(first_node):
            self.click(first_node)
            first_node=self.finds(self.is_downloads_root,label="Downloads root after drawer opened")
        self.click(first_node)
        if fixture_name is not None:
            return self.finds(is_fixture,label="authored fixture after selecting Downloads")

    def finds_ordered(self, predicates, *, label):
        # Match by priority within one snapshot, not by XML traversal order.
        # The picker navigation button can be visible while the drawer is open.
        def visible(node):
            return node.get("bounds","[0,0][0,0]")!="[0,0][0,0]"
        deadline=time.monotonic()+26
        while time.monotonic()<deadline:
            try:
                nodes=self.dump()
                for predicate in predicates:
                    item=next((node for node in nodes if visible(node) and predicate(node)),None)
                    if item is not None:return item
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                pass
            time.sleep(.25)
        raise AssertionError(f"Android UI element missing: {label}; {self.diagnostic()}")

    def exported(self,target):
        from shlex import quote
        before=self.apks()
        self.click(self.finds(lambda n:self.exact("Guardar APK firmada")(n) and n.get("enabled")=="true",
                             scroll=True,seconds=90,label="enabled Maker APK export"))
        self.downloads()
        self.submit_android28_save()
        # On small viewports Maker's status is below the visible area after SAF returns.
        # Require a fresh complete ZIP in the selected Downloads root, not that status text.
        deadline=time.monotonic()+95
        last_size=-1
        last_state="no new APK"
        while time.monotonic()<deadline:
            try:
                files=self.apks()-before
                if len(files)>1:raise AssertionError("More than one fresh APK in disposable Downloads")
                if files:
                    remote="/sdcard/Download/"+next(iter(files))
                    size=int(self.run("shell","stat","-c","%s",quote(remote),timeout=8))
                    if size>16*1024*1024:raise AssertionError("Generated synthetic APK exceeded the lab bound")
                    last_state="new APK incomplete or still being written"
                    if size>1024 and size!=last_size:
                        last_size=size
                        self.run("pull",remote,str(target),timeout=30)
                        if target.stat().st_size==size and self.complete_apk(target):
                            self.run("shell","rm","--",quote(remote))
                            print("PASS DocumentsUI export: one complete new APK in Downloads",flush=True)
                            return
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,FileNotFoundError,ValueError):
                last_size=-1
            time.sleep(.6)
        raise AssertionError(f"DocumentsUI export failed ({last_state}); {self.diagnostic()}")

    @staticmethod
    def complete_apk(target):
        try:
            with zipfile.ZipFile(target) as z:
                return ({"AndroidManifest.xml","classes.dex"} <= set(z.namelist())
                        and sum(x.file_size for x in z.infolist()) <= 64*1024*1024
                        and z.testzip() is None)
        except (zipfile.BadZipFile,RuntimeError,NotImplementedError):
            return False

    def apks(self):
        return {x for x in self.run("shell","ls","-1","/sdcard/Download").splitlines()
                if x.lower().endswith(".apk")}


def import_fixture(dev,name):
    dev.tap("Elegir ROM .gba")
    dev.click(dev.downloads(fixture_name=name))
    dev.see("Personalizar juego")


def consent_button(which):
    rid={"positive":"android:id/button1","cancel":"android:id/button2"}[which]
    return lambda n:(n.get("package")==MAKER and n.get("resource-id")==rid
                     and n.get("class")=="android.widget.Button")


def check_cover_menu(dev, version):
    dev.tap("Buscar portada",scroll=True)
    if version=="0.1.12":
        dev.see("Portada o ícono")
        for label in ("Libretro · carátulas y capturas","GB Hardware Database · fotos de la placa",
                      "Ver las portadas regionales en LaunchBox","Usar una imagen que guardé",
                      "Ver diseño original sin internet","Buscar imágenes reutilizables en Wikimedia"):
            dev.see(label,scroll=True)
        print("PASS route labels for authored BPES; no external source claims",flush=True)
        dev.tap("Ver diseño original sin internet",scroll=True)
        return

    dev.see("Buscar sugerencias de portada")
    dev.see("Región para las carátulas de Libretro",scroll=True)
    for label,checked in (("Libretro · Arte del editor","true"),
                          ("Wikimedia Commons · Imágenes reutilizables","false"),
                          ("Openverse · Fotos temáticas CC0","false")):
        node=dev.see(label,scroll=True)
        assert node.get("class")=="android.widget.CheckBox" and node.get("checked")==checked, "unexpected defaults"
    print("PASS cover consent sources and default choices on Android",flush=True)
    submit=lambda:dev.finds(consent_button("positive"),label="cover consent primary action android:id/button1")
    assert submit().get("enabled")=="true","Libretro default not ready"
    # Empty thematic input must not result in a broad network query.
    dev.tap("Openverse · Fotos temáticas CC0",scroll=True)
    assert submit().get("enabled")=="false","empty theme did not block submit"
    dev.tap("Openverse · Fotos temáticas CC0",scroll=True)
    assert submit().get("enabled")=="true","returning to Libretro default did not restore readiness"
    dev.click(dev.finds(consent_button("cancel"),label="cover consent cancel android:id/button2"))
    print("PASS unified BPES provider labels, local defaults, and empty theme negative; no provider invoked",flush=True)
    dev.tap("Ver diseños sin internet",scroll=True)


def run(args):
    if os.name!="posix" or not os.access("/dev/kvm",os.R_OK|os.W_OK):
        raise RuntimeError("KVM host unavailable; no Android smoke ran")
    if not re.fullmatch(r"emulator-\d+",args.serial):
        raise RuntimeError("Select a disposable emulator-NNNN. A phone is not supported.")
    sha=hashlib.sha256(args.apk.read_bytes()).hexdigest()
    assert sha==args.sha256.lower(),"local APK does not match the exact expected release"
    badging=subprocess.check_output([args.aapt2,"dump","badging",str(args.apk)],text=True)
    version_code={"0.1.12":13,"0.1.14":15}[args.maker_version]
    assert f"package: name='{MAKER}' versionCode='{version_code}' versionName='{args.maker_version}'" in badging
    subprocess.run([args.apksigner,"verify",str(args.apk)],check=True)
    dev=Device(args.adb,args.serial)
    assert dev.run("shell","getprop","ro.kernel.qemu")=="1"
    assert dev.run("shell","getprop","sys.boot_completed")=="1"
    assert dev.run("shell","getprop","ro.build.version.sdk")=="28","SAF input contract is Android API 28 only"
    assert f"package:{MAKER}" not in dev.run("shell","pm","list","packages",MAKER).splitlines(), "use a fresh AVD"
    sizes=re.findall(r"(\d+)x(\d+)",dev.run("shell","wm","size"))
    if sizes:dev.screen=tuple(map(int,sizes[-1]))
    # Local-gallery controls intentionally work with the guest offline.
    dev.run("shell","svc","wifi","disable")
    dev.run("shell","svc","data","disable")
    dev.run("shell","input","keyevent","82")
    dev.run("shell","mkdir","-p","/sdcard/Download")
    with tempfile.TemporaryDirectory(prefix="maker-cover-") as raw:
        work=Path(raw)
        rom=fixture()
        f=work/("MakerCoverSmoke_"+uuid.uuid4().hex[:7]+".gba")
        f.write_bytes(rom)
        dev.run("push",str(f),"/sdcard/Download/"+f.name)
        dev.run("install","--no-streaming",str(args.apk),timeout=120)
        dev.open_maker()
        import_fixture(dev,f.name)
        check_cover_menu(dev,args.maker_version)
        dev.see("Elige una portada o un ícono")
        tile=lambda n:n.get("package")==MAKER and n.get("content-desc","").startswith("Gema pixelada, Original,")
        dev.click(dev.finds(tile,scroll=True))
        dev.tap("Usar como ícono")
        dev.see("Ícono: diseño original",scroll=True)
        dev.tap("Crear APK")
        first=work/"first.apk"
        dev.exported(first)
        subprocess.run([args.apksigner,"verify",str(first)],check=True)
        first_hash=verify_generated(first,rom,True)
        print("PASS original art selected; valid 192×192 PNG + credits embedded",flush=True)

        dev.run("shell","am","force-stop",MAKER)
        dev.open_maker()
        edit=lambda n:n.get("package")==MAKER and n.get("content-desc","").startswith("Editar: ")
        dev.click(dev.finds(edit,scroll=True))
        dev.see("Ícono: diseño original",scroll=True)
        dev.tap("Crear APK")
        rebuilt=work/"rebuilt.apk"
        dev.exported(rebuilt)
        assert verify_generated(rebuilt,rom,True)==first_hash,"selected artwork changed after process death"
        print("PASS selected icon survives force-stop and reconstruction (same PNG SHA-256)",flush=True)

        dev.click(dev.finds(edit,scroll=True))
        dev.tap("Usar ícono pixelado",scroll=True)
        dev.tap("Crear APK")
        control=work/"default-icon.apk"
        dev.exported(control)
        assert verify_generated(control,rom,False)!=first_hash,"selected art equals default control"
        print("PASS reset-to-default negative control changes bytes and omits credits",flush=True)


def self_test():
    import zlib
    data=fixture()
    assert data[0xac:0xb0]==b"BPES" and data[0xbc]==0
    def chunk(kind,payload):
        return struct.pack(">I",len(payload))+kind+payload+struct.pack(">I",zlib.crc32(kind+payload))
    def fake_png(red):
        header=struct.pack(">IIBBBBB",192,192,8,2,0,0,0)
        pixels=(b"\x00"+bytes((red,42,62))*192)*192
        return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",header)+chunk(b"IDAT",zlib.compress(pixels))+chunk(b"IEND",b"")
    def fake_archive(red,description=None):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,"w") as z:
            z.writestr("assets/game.gba",data)
            z.writestr(ICON,fake_png(red))
            if description:z.writestr(CREDITS,description)
        stream.seek(0)
        return stream
    a=verify_generated(fake_archive(1,ORIGINAL),data,True)
    assert a==verify_generated(fake_archive(1,ORIGINAL),data,True)
    assert a!=verify_generated(fake_archive(2),data,False)
    try:
        verify_generated(fake_archive(1),data,True)
        raise RuntimeError("missing credit accepted")
    except KeyError:
        pass
    sample=fake_archive(1,ORIGINAL)
    with zipfile.ZipFile(sample,"a") as app:
        app.writestr("AndroidManifest.xml",b"fixture")
        app.writestr("classes.dex",b"fixture")
    assert Device.complete_apk(sample)
    assert not Device.complete_apk(io.BytesIO(sample.getvalue()[:-32]))
    assert not Device.complete_apk(fake_archive(1,ORIGINAL))
    shown=("  mShowRequested=true mShowExplicitlyRequested=false "
           "mShowForced=false mInputShown=true\r\n")
    assert ime_state(shown) is True
    assert ime_state(shown.replace("mInputShown=true","mInputShown=false")) is False
    for unknown in (None,"","mInputShown=true","prefix "+shown,shown+shown,shown.replace("true\r","trueExtra\r")):
        assert ime_state(unknown) is None
    def doc(text="", rid="", desc=""):
        return ET.Element("node",{"text":text,"resource-id":rid,"content-desc":desc,
                         "class":"android.widget.TextView","package":"com.android.documentsui",
                         "enabled":"true","bounds":"[0,0][100,100]"})
    root=doc("Downloads","android:id/title")
    toolbar=doc("Downloads","com.android.documentsui:id/toolbar_title")
    button=doc(desc="Show roots")
    file=doc("MakerCoverTest.gba")
    class PickerFixture(Device):
        def __init__(self,*screens):
            self.screens=iter(screens)
            self.screen=(400,720)
            self.clicks=[]
        def dump(self):
            return next(self.screens)
        def click(self,node):
            self.clicks.append(node)
    already=PickerFixture([button,toolbar,file])
    assert already.downloads(fixture_name="MakerCoverTest.gba") is file and not already.clicks
    open_drawer=PickerFixture([button,toolbar,root],[file])
    assert open_drawer.downloads(fixture_name="MakerCoverTest.gba") is file and open_drawer.clicks==[root]
    closed_drawer=PickerFixture([toolbar,button],[toolbar,root],[file])
    assert closed_drawer.downloads(fixture_name="MakerCoverTest.gba") is file
    assert closed_drawer.clicks==[button,root] and not Device.is_downloads_root(toolbar)
    export=PickerFixture([toolbar,button],[toolbar,root])
    assert export.downloads() is None and export.clicks==[button,root]
    action=ET.Element("node",{"package":MAKER,"resource-id":"android:id/button1",
                            "class":"android.widget.Button","text":"Buscar en\nfuentes elegidas",
                            "enabled":"false"})
    assert consent_button("positive")(action) and not consent_button("cancel")(action)
    action.set("package","com.android.documentsui")
    assert not consent_button("positive")(action)
    class SnapshotProbe(Device):
        def __init__(self,raw):
            self.raw=raw
            self.calls=[]
        def run(self,*args,**kwargs):
            self.calls.append(args[1])
            return self.raw if args[1]=="cat" else ""
    snapshot=SnapshotProbe('<hierarchy><node package="app.gbamaker.maker"/></hierarchy>')
    assert len(snapshot.dump())==1 and snapshot.calls==["rm","uiautomator","cat"]
    try:SnapshotProbe("<hierarchy/>").dump()
    except ET.ParseError:pass
    else:raise AssertionError("accepted stale/empty accessibility tree")
    print("PASS fixture header/checksum, PNG fingerprint/carryover, default negatives, SAF routing; no Android ran")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true",help="test fixture/archive oracles without Android")
    p.add_argument("--fixture-only",type=Path,help="write authored 512-byte BPES fixture; no Android")
    p.add_argument("--apk",type=Path)
    p.add_argument("--maker-version",choices=("0.1.12","0.1.14"),default="0.1.12")
    p.add_argument("--sha256")
    p.add_argument("--adb",default="adb")
    p.add_argument("--aapt2",default="aapt2")
    p.add_argument("--apksigner",default="apksigner")
    p.add_argument("--serial")
    p.add_argument("--disposable-avd",action="store_true")
    ns=p.parse_args()
    if ns.self_test:
        self_test()
        return
    if ns.fixture_only:
        ns.fixture_only.write_bytes(fixture())
        return
    if not (ns.apk and ns.sha256 and ns.serial and ns.disposable_avd):
        p.error("--apk, --sha256, --serial and --disposable-avd are required")
    run(ns)


if __name__=="__main__":
    main()
