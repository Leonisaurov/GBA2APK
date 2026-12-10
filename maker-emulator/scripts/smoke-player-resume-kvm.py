#!/usr/bin/env python3
"""Exact Player cold restart; assert authored game pixels, not just a toast."""
import argparse
import importlib.util
import os
import re
import struct
import subprocess
import tempfile
import time
import zlib
from pathlib import Path


def sibling(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


scripts=Path(__file__).resolve().parent
battery=sibling("battery_fixture",scripts/"smoke-player-battery-kvm.py")
lab=battery.lab
png=sibling("android_screen_png",scripts.parent/"experiments/link-serial-only/sdk-link-png.py")
# ARM7TDMI opcodes assembled from fixtures/resume-cartridge.S, .text at
# 08000000. Keeping them explicit avoids an NDK dependency in this lab.
WORDS=(
    0xe3a00301,0xe59f1068,0xe1c010b0,0xe3a0501f,0xeb000006,0xe59f005c,
    0xe1d010b0,0xe3110001,0x1afffffc,0xe3a05b1f,0xeb000000,0xeafffffe,
    0xe3a02406,0xe3a030a0,0xe3a06e3e,0xe3a04000,0xe1a01005,0xe354006c,
    0xa3540084,0xb1a01006,0xe354006c,0xb1a01005,0xe0c210b2,0xe2844001,
    0xe35400f0,0x1afffff5,0xe2533001,0x1afffff2,0xe12fff1e,0x00000403,0x04000130,
)


def fixture_rom():
    buf=bytearray(512)
    struct.pack_into("<I",buf,0,0xea00002e)
    buf[0xa0:0xb2]=b"RESUME TEST RSMQ00"
    buf[0xb2]=0x96
    buf[0xbd]=(-sum(buf[0xa0:0xbd])-0x19)&255
    struct.pack_into(f"<{len(WORDS)}I",buf,0xc0,*WORDS)
    return bytes(buf)


def phase(decoded):
    """Only accept a complete green stripe witness between uniform red/blue."""
    w,h=decoded[:2]
    if w<=h:return "unmatched"
    fit=min(w/240,h/160)
    candidates=[]
    for factor in (1,.96,.92,.88,.84,.80,.76,.72,.68,.60,.52):
        for delta in (0,-h*.02,h*.02,-h*.04,h*.04):
            k=fit*factor
            project=lambda x,y:(round(w/2+(x-120)*k),round(h/2+(y-80)*k+delta))
            candidates.append(tuple(project(x,y) for x in (88,102,120,138,152) for y in (48,64,80,96,112)))
    colors=png.points(decoded,{p for seq in candidates for p in seq})
    def match(rgb,index):
        return rgb[index]>=190 and all(x<=65 for j,x in enumerate(rgb) if j!=index)
    matches=set()
    for seq in candidates:
        if not all(match(colors[p],1) for p in seq[10:15]):continue
        others=seq[:10]+seq[15:]
        for color,index in (("red",0),("blue",2)):
            if all(match(colors[p],index) for p in others):matches.add(color)
    return next(iter(matches)) if len(matches)==1 else "unmatched"


class Device(battery.Device):
    def expect_phase(self,wanted,seconds=16):
        deadline=time.monotonic()+seconds
        observed="unavailable"
        consecutive=0
        while time.monotonic()<deadline:
            if self.current_focus() not in ("player-direct","player-owned-other-window"):
                time.sleep(.25)
                continue
            try:
                data=subprocess.check_output(self.cmd+["exec-out","screencap","-p"],timeout=8)
                observed=phase(png.decode(data))
            except (ValueError,subprocess.CalledProcessError,subprocess.TimeoutExpired):
                observed="unavailable"
            consecutive=consecutive+1 if observed==wanted else 0
            if consecutive>=2:return
            time.sleep(.25)
        raise AssertionError(f"Expected authored {wanted} game frame, got {observed}; {self.diagnostic()}")

    def saves(self):
        self.click(self.wait_toolbar())
        self.action(battery.PARTIDAS)

    def save_action(self,label,*,tap=True):
        deadline=time.monotonic()+22
        moves=0
        while time.monotonic()<deadline:
            nodes=self.dump()
            if self.current_focus() not in ("player-direct","player-owned-other-window"):continue
            node=battery.dialog_action(nodes,self.player,label,detail=True)
            if node:
                if tap:self.click(node)
                return
            close=next((n for n in nodes if n.get("package")==self.player and
                        n.get("content-desc")=="Cerrar Partidas" and lab.actionable(n)),None)
            panes=[lab.rect(n) for n in nodes if n.get("package")==self.player and
                   n.get("class")=="android.widget.ScrollView" and
                   n.get("scrollable")=="true" and lab.fully_visible(n)]
            if close is not None and len(panes)==1 and moves<4:
                x1,y1,x2,y2=panes[0]
                x=(x1+x2)//2
                self.run("shell","input","swipe",str(x),str(y1+(y2-y1)*4//5),
                         str(x),str(y1+(y2-y1)//5),"250")
                moves+=1
            time.sleep(.25)
        raise AssertionError(f"Missing real {label} action in Partidas; {self.diagnostic()}")

    def restart(self):
        previous=self.wait_processes("new")
        self.run("shell","am","force-stop",self.player,timeout=15)
        self.wait_processes("stopped")
        started=time.monotonic()
        self.open(self.player)
        self.wait_processes("new",previous)
        return started


def run(args):
    if not args.disposable_avd or not re.fullmatch(r"emulator-\d+",args.serial):
        raise RuntimeError("Use an explicitly selected disposable emulator")
    if not os.access("/dev/kvm",os.R_OK|os.W_OK):
        raise RuntimeError("KVM host unavailable; no Android resume test ran")
    d=Device(args.adb,args.serial)
    assert d.run("shell","getprop","ro.kernel.qemu")=="1"
    assert d.run("shell","getprop","ro.build.version.sdk")=="28"
    assert d.run("shell","getprop","sys.boot_completed")=="1"
    with tempfile.TemporaryDirectory(prefix="maker-resume-sdk-") as tmp:
        w=Path(tmp)
        rom=w/"authored-resume.gba"
        rom.write_bytes(fixture_rom())
        apk,pkg=lab.pack(args,w,rom)
        assert f"package:{pkg}" not in d.run("shell","pm","list","packages",pkg).splitlines()
        d.run("shell","svc","wifi","disable")
        d.run("shell","svc","data","disable")
        d.run("shell","wm","size","400x720")
        d.run("shell","wm","density","160")
        d.wake()
        d.run("install","--no-streaming",str(apk),timeout=120)
        d.open(pkg)
        d.screen=d.viewport()
        d.expect_phase("red")
        # Warm up Android's first-immersive system dialog, then start a new
        # measured process. Any earlier auto state was red (A was not sent).
        started=d.restart()
        d.expect_phase("red")
        d.run("shell","input","keyevent","KEYCODE_X")
        d.expect_phase("blue")
        d.saves()
        d.save_action("Guardar rápido")
        # Give the owner thread time to finish staging the quick state. A
        # stopped process <30s from launch cannot have auto-saved this blue.
        time.sleep(1.25)
        previous=d.wait_processes("new")
        d.run("shell","am","force-stop",d.player,timeout=15)
        d.wait_processes("stopped")
        assert time.monotonic()-started<29.0,"Quick-only test exceeded the automatic save interval"
        d.open(d.player)
        d.wait_processes("new",previous)
        d.expect_phase("blue")
        print("PASS quick state restored the blue fixture in a distinct process, before any blue autosave was possible",flush=True)
        d.saves()
        d.save_action("Desactivar reanudación")
        # The preference's alternate action must be present before stopping.
        # Looking at the menu will never trigger that action.
        d.save_action("Activar reanudación",tap=False)
        d.restart()
        d.expect_phase("red")
        d.saves()
        d.save_action("Cargar rápido")
        d.expect_phase("blue")
        print("PASS opt-out boots red in another process, leaving manual quick load intact",flush=True)


def test_image(background,stripe):
    w,h=360,240
    def chunk(kind,body):
        return struct.pack(">I",len(body))+kind+body+struct.pack(">I",zlib.crc32(kind+body))
    row=b"\0"+bytes(background)*162+bytes(stripe)*36+bytes(background)*162
    return png.decode(png.PNG+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+
        chunk(b"IDAT",zlib.compress(row*h))+chunk(b"IEND",b""))


def self_test():
    r=fixture_rom()
    assert len(r)==512 and r[0xa0:0xb0]==b"RESUME TEST RSMQ"
    assert (sum(r[0xa0:0xbe])+0x19)%256==0
    assert phase(test_image((255,0,0),(0,255,0)))=="red"
    assert phase(test_image((0,0,255),(0,255,0)))=="blue"
    assert phase(test_image((0,0,255),(0,0,255)))=="unmatched"
    assert phase(test_image((255,0,0),(0,0,0)))=="unmatched"
    assert phase(test_image((0,255,0),(0,255,0)))=="unmatched"
    print("PASS authored resume ROM and screenshot signatures with missing-stripe/flat-color controls")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--fixture",type=Path)
    p.add_argument("--maker",type=Path)
    p.add_argument("--maker-version",choices=("0.1.24",),default="0.1.24")
    p.add_argument("--sha256")
    p.add_argument("--sdk",type=Path,default=os.environ.get("ANDROID_SDK_ROOT") or os.environ.get("ANDROID_HOME"))
    p.add_argument("--serial")
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--adb",default="adb")
    p.add_argument("--java",default="java")
    p.add_argument("--keytool",default="keytool")
    args=p.parse_args()
    if args.self_test:self_test();return
    if args.fixture:args.fixture.write_bytes(fixture_rom());return
    if not (args.maker and args.sha256 and re.fullmatch(r"[0-9a-f]{64}",args.sha256) and args.sdk and args.serial):
        p.error("set --disposable-avd --serial --maker --sha256 --sdk")
    run(args)


if __name__=="__main__":
    main()
