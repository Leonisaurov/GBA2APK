#!/usr/bin/env python3
"""Smoke exact Maker 0.1.12 on a fresh disposable accelerated Android AVD."""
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


class Device:
    def __init__(self, adb, serial):
        self.cmd = [adb, "-s", serial]
        self.screen = (400, 720)

    def run(self, *args, timeout=40):
        return subprocess.check_output(self.cmd + list(args), text=True, timeout=timeout).strip()

    def dump(self):
        f = "/data/local/tmp/maker-cover-kvm.xml"
        self.run("shell", "uiautomator", "dump", f)
        return ET.fromstring(self.run("shell", "cat", f)).findall(".//node")

    def click(self, node):
        xy = list(map(int, re.findall(r"\d+", node.get("bounds", ""))))
        assert len(xy) == 4 and xy[2] > xy[0] and xy[3] > xy[1], node.attrib
        self.run("shell", "input", "tap", str((xy[0]+xy[2])//2), str((xy[1]+xy[3])//2))

    def finds(self, predicate, *, seconds=26, scroll=False):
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
        raise AssertionError(f"Android UI element missing ({loops} scans): {predicate}")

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

    def downloads(self):
        self.finds(lambda n:"documentsui" in n.get("package","").lower())
        self.click(self.finds(lambda n:n.get("content-desc","") in
                             ("Show roots","Mostrar raíces","Open navigation drawer","Abrir panel de navegación")))
        self.click(self.finds(lambda n:fold(n.get("text")) in ("downloads","descargas") and
                             "documentsui" in n.get("package","").lower()))

    def exported(self, target):
        before=self.apks()
        self.tap("Guardar APK firmada",scroll=True,seconds=90)
        self.downloads()
        self.click(self.finds(lambda n:"documentsui" in n.get("package","").lower()
                       and (n.get("resource-id","").endswith(":id/button_save")
                            or fold(n.get("text")) in ("save","guardar"))))
        self.finds(lambda n:n.get("package")==MAKER and (n.get("text","").startswith("APK guardada.")),
                   seconds=90)
        files=self.apks()-before
        assert len(files)==1,files
        remote="/sdcard/Download/"+files.pop()
        self.run("pull",remote,str(target),timeout=90)
        # Only delete the test export, never other downloads.
        from shlex import quote
        self.run("shell","rm","--",quote(remote))

    def apks(self):
        return {x for x in self.run("shell","ls","-1","/sdcard/Download").splitlines()
                if x.lower().endswith(".apk")}


def import_fixture(dev,name):
    dev.tap("Elegir ROM .gba")
    dev.downloads()
    dev.click(dev.finds(lambda n:fold(n.get("text")) == fold(name)
                        and "documentsui" in n.get("package","").lower()))
    dev.see("Personalizar juego")


def run(args):
    if os.name!="posix" or not os.access("/dev/kvm",os.R_OK|os.W_OK):
        raise RuntimeError("KVM host unavailable; no Android smoke ran")
    if not re.fullmatch(r"emulator-\d+",args.serial):
        raise RuntimeError("Select a disposable emulator-NNNN. A phone is not supported.")
    sha=hashlib.sha256(args.apk.read_bytes()).hexdigest()
    assert sha==args.sha256.lower(),"local APK does not match the exact expected release"
    badging=subprocess.check_output([args.aapt2,"dump","badging",str(args.apk)],text=True)
    assert "package: name='app.gbamaker.maker' versionCode='13' versionName='0.1.12'" in badging
    subprocess.run([args.apksigner,"verify",str(args.apk)],check=True)
    dev=Device(args.adb,args.serial)
    assert dev.run("shell","getprop","ro.kernel.qemu")=="1"
    assert dev.run("shell","getprop","sys.boot_completed")=="1"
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
        dev.tap("Buscar portada",scroll=True)
        dev.see("Portada o ícono")
        for label in ("Libretro · carátulas y capturas","GB Hardware Database · fotos de la placa",
                      "Ver las portadas regionales en LaunchBox","Usar una imagen que guardé",
                      "Ver diseño original sin internet","Buscar imágenes reutilizables en Wikimedia"):
            dev.see(label,scroll=True)
        print("PASS route labels for authored BPES; no external source claims",flush=True)
        dev.tap("Ver diseño original sin internet",scroll=True)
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
    print("PASS fixture header/checksum, PNG fingerprint/carryover, default negatives; no Android ran")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true",help="test fixture/archive oracles without Android")
    p.add_argument("--fixture-only",type=Path,help="write authored 512-byte BPES fixture; no Android")
    p.add_argument("--apk",type=Path)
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
