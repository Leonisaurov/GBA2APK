#!/usr/bin/env python3
"""Exact release Player battery .sav export; disposable offline Android only."""
import argparse
import importlib.util
import os
import re
import struct
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
from pathlib import Path

p=Path(__file__).with_name("smoke-player-cheats-kvm.py")
spec=importlib.util.spec_from_file_location("player_sdk_lab",p)
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
PARTIDAS="Partidas"
EXPORT="Exportar guardado del cartucho"
MARKERS=((8,0x6b),(15,0xa4))
SAV_SIZE=32768
SAFE_NAME=re.compile(r"[A-Za-z0-9 _-]{1,56}-respaldo[.]sav")
PID_FRAME="First mGBA bitmap drawn on Android Canvas"


def fixture_rom():
    """Authored ARM fixture sets two SRAM bytes and loops; no copyrighted ROM."""
    buf=bytearray(512)
    struct.pack_into("<I",buf,0,0xea00002e)
    buf[0xa0:0xac]=b"SAVE FIXTURE"
    buf[0xac:0xb0]=b"SBQA"
    buf[0xb0:0xb2]=b"00"
    buf[0xb2]=0x96
    buf[0xbd]=(-sum(buf[0xa0:0xbd])-0x19)&255
    struct.pack_into("<6I",buf,0xc0,0xe59f0018,0xe3a0106b,0xe5c01008,
                     0xe3a010a4,0xe5c0100f,0xeafffffe)
    struct.pack_into("<I",buf,0xe0,0x0e000000)
    buf[0x100:0x109]=b"SRAM_V113"
    return bytes(buf)


def expected_save():
    save=bytearray([0xff])*SAV_SIZE
    for offset,value in MARKERS:
        save[offset]=value
    return bytes(save)


def exact_save(data):
    return len(data)==SAV_SIZE and data==expected_save()


def dialog_action(nodes,package,label,*,detail=False):
    own=[n for n in nodes if n.get("package")==package and lab.fully_visible(n)]
    heading="Cerrar menú del juego" if label==PARTIDAS else "Cerrar Partidas"
    if not any(n.get("content-desc")==heading and lab.actionable(n) for n in own):
        return None
    def text(n):
        return (n.get("text") or "").splitlines()[0] if n.get("text") else ""
    matches=[n for n in own if lab.actionable(n) and n.get("class")=="android.widget.Button"
             and (text(n)==label if detail else label in (n.get("text"),n.get("content-desc")))]
    return matches[0] if len(matches)==1 else None


class Device(lab.PlayerDevice):
    def frame(self):
        pid=next(iter(self.wait_processes("new")))
        deadline=time.monotonic()+25
        while time.monotonic()<deadline:
            raw=self.lab_output("logcat","-d","--pid",str(pid),"-v","raw","-s","MakerDirectProof:I") or ""
            if PID_FRAME in raw.splitlines():return
            time.sleep(.25)
        raise AssertionError(f"Fresh synthetic Player did not report its first mGBA frame; {self.diagnostic()}")

    def action(self,label):
        deadline=time.monotonic()+30
        swipes=0
        while time.monotonic()<deadline:
            try:
                nodes=self.dump()
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                time.sleep(.25);continue
            if self.current_focus() not in ("player-direct","player-owned-other-window"):
                time.sleep(.25);continue
            node=dialog_action(nodes,self.player,label,detail=label==EXPORT)
            if node is not None:
                self.click(node)
                return
            if label==EXPORT and swipes<5:
                # Scope movement to this exact submenu's visible scroll pane.
                open_saves=any(self.word("Cerrar Partidas")(n) and lab.actionable(n) for n in nodes)
                panes=[lab.rect(n) for n in nodes if n.get("package")==self.player
                       and n.get("class")=="android.widget.ScrollView"
                       and n.get("scrollable")=="true" and lab.fully_visible(n)]
                if open_saves and len(panes)==1:
                    x1,y1,x2,y2=panes[0]
                    x=(x1+x2)//2
                    self.run("shell","input","swipe",str(x),str(y1+(y2-y1)*4//5),
                             str(x),str(y1+(y2-y1)//5),"300")
                    swipes+=1
            time.sleep(.25)
        raise AssertionError(f"Player menu did not expose actionable {label}; {self.diagnostic()}")

    def open_export(self):
        self.click(self.wait_toolbar())
        self.action(PARTIDAS)
        self.action(EXPORT)
        editor=self.finds(self.is_title_editor,label="focused local backup DocumentsUI editor")
        if self.current_focus()!="documentsui" or not SAFE_NAME.fullmatch(editor.get("text","")):
            raise AssertionError("Backup picker did not show the synthetic local .sav title")
        return editor.get("text")

    def output_names(self):
        return {n for n in self.run("shell","ls","-1","/sdcard/Download",timeout=8).splitlines()
                if n.lower().endswith(".sav")}

    def cancel_export(self):
        if self.current_focus()!="documentsui":raise AssertionError("Not in the local save picker")
        deadline=time.monotonic()+8
        while time.monotonic()<deadline and self.input_method_visible() is None:time.sleep(.25)
        if self.input_method_visible() is True:
            self.back()
            until=time.monotonic()+8
            while time.monotonic()<until and self.input_method_visible() is not False:time.sleep(.25)
        if self.current_focus()!="documentsui" or self.input_method_visible() is not False:
            raise AssertionError("Could not verify picker with hidden IME before cancel")
        self.back()
        self.wait_toolbar()

    def verify_export(self,name,work):
        from shlex import quote
        assert SAFE_NAME.fullmatch(name),"Unexpected synthetic output name"
        deadline=time.monotonic()+45
        state="no .sav in Downloads"
        path="/sdcard/Download/"+name
        target=work/"checked-fixture.sav"
        while time.monotonic()<deadline:
            names=self.output_names()
            if names-{name}:raise AssertionError("Unexpected additional .sav in disposable Downloads")
            if name in names:
                try:
                    size=self.run("shell","stat","-c","%s",quote(path),timeout=8)
                    if int(size)>SAV_SIZE:raise AssertionError("Oversize battery file")
                    state="incomplete battery file"
                    if int(size)==SAV_SIZE:
                        self.run("pull",path,str(target),timeout=15)
                        if exact_save(target.read_bytes()):return
                        state="32 KiB file without exact authored bytes"
                except (subprocess.CalledProcessError,subprocess.TimeoutExpired,OSError,ValueError):
                    state="ADB could not read the exported battery file"
            time.sleep(.35)
        raise AssertionError(f"Battery SAF output validation failed: {state}; {self.diagnostic()}")


def run(args):
    if not args.disposable_avd or not re.fullmatch(r"emulator-\d+",args.serial):
        raise RuntimeError("Use an explicitly selected disposable emulator")
    if not os.access("/dev/kvm",os.R_OK|os.W_OK):
        raise RuntimeError("KVM host unavailable; no Android battery export ran")
    d=Device(args.adb,args.serial)
    assert d.run("shell","getprop","ro.kernel.qemu")=="1"
    assert d.run("shell","getprop","ro.build.version.sdk")=="28"
    assert d.run("shell","getprop","sys.boot_completed")=="1"
    with tempfile.TemporaryDirectory(prefix="maker-battery-sdk-") as tmp:
        w=Path(tmp)
        rom=w/"synthetic-sram.gba"
        rom.write_bytes(fixture_rom())
        apk,pkg=lab.pack(args,w,rom)
        assert f"package:{pkg}" not in d.run("shell","pm","list","packages",pkg).splitlines()
        d.run("shell","svc","wifi","disable")
        d.run("shell","svc","data","disable")
        d.run("shell","wm","size","400x720")
        d.run("shell","wm","density","160")
        d.wake()
        d.run("shell","mkdir","-p","/sdcard/Download")
        assert not d.output_names(),"Use an empty disposable Downloads for battery export"
        d.run("install","--no-streaming",str(apk),timeout=120)
        d.open(pkg)
        d.screen=d.viewport()
        d.frame()
        print("PASS exact Player drew an authored SRAM cartridge in compact landscape",flush=True)
        original=d.open_export()
        d.cancel_export()
        assert not d.output_names(),"Cancel created a .sav"
        print("PASS canceled Player battery export returned to game with no file",flush=True)
        assert d.open_export()==original,"Export filename changed after cancel"
        d.downloads()
        d.finds(lambda n:d.is_title_editor(n) and n.get("text")==original,label="unchanged .sav filename in Downloads")
        d.submit_android28_save()
        d.verify_export(original,w)
        print("PASS one exported synthetic .sav via Android DocumentsUI: all 32768 bytes match SRAM",flush=True)


def self_test():
    rom=fixture_rom()
    assert len(rom)==512 and rom[0xa0:0xb0]==b"SAVE FIXTURESBQA"
    assert (sum(rom[0xa0:0xbe])+0x19)%256==0
    assert struct.unpack_from("<6I",rom,0xc0)==(0xe59f0018,0xe3a0106b,0xe5c01008,
                                               0xe3a010a4,0xe5c0100f,0xeafffffe)
    baseline=expected_save()
    assert exact_save(baseline) and len(baseline)==32768
    for wrong in (baseline[:-1],baseline+b"\0",b"\xff"*SAV_SIZE,
                  baseline[:48]+b"\x00"+baseline[49:]):
        assert not exact_save(wrong)
    for unsafe in ("../bad-respaldo.sav","bad-respaldo.sav.apk","x;bad-respaldo.sav"):
        assert not SAFE_NAME.fullmatch(unsafe)
    owner="app.test.synthetic"
    def button(**kwargs):
        attrs={"package":owner,"class":"android.widget.Button","bounds":"[25,55][200,100]",
               "enabled":"true","clickable":"true",**kwargs}
        return ET.Element("node",attrs)
    close=button(**{"content-desc":"Cerrar Partidas"})
    export=button(text=EXPORT+"\nCrea una copia .sav, no un estado del juego")
    assert dialog_action([close,export],owner,EXPORT,detail=True) is export
    assert dialog_action([export],owner,EXPORT,detail=True) is None
    assert dialog_action([close,export,export],owner,EXPORT,detail=True) is None
    assert dialog_action([close,button(text=EXPORT,enabled="false")],owner,EXPORT,detail=True) is None
    assert dialog_action([close,button(text=EXPORT,package="foreign")],owner,EXPORT,detail=True) is None
    print("PASS synthetic SRAM fixture, exact 32-KiB oracle and strict menu matchers; no Android ran")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--fixture",type=Path)
    p.add_argument("--serial")
    p.add_argument("--maker",type=Path)
    p.add_argument("--sha256")
    p.add_argument("--sdk",type=Path)
    p.add_argument("--adb",default="adb")
    p.add_argument("--java",default="java")
    p.add_argument("--keytool",default="keytool")
    p.add_argument("--disposable-avd",action="store_true")
    args=p.parse_args()
    args.maker_version="0.1.23"
    if args.self_test:return self_test()
    if args.fixture:
        args.fixture.write_bytes(fixture_rom())
        return
    if not(args.serial and args.maker and args.sha256 and args.sdk):
        p.error("set --serial --maker --sha256 --sdk --disposable-avd")
    run(args)


if __name__=="__main__":main()
